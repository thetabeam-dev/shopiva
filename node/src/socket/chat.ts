import type { Namespace } from "socket.io";
import { db } from "../config/database.js";
import { chatModel, type ParticipantRole } from "../models/chat.js";
import { createAndEmitNotification, appRoleToNotificationRole } from "../services/notifications.js";
import { sendFcmForActivities } from "../services/firebaseConfig.js";
import { hasDeviceTokens } from "../services/userDeviceTokens.js";
import { MODERATION_CONFIG } from "../utils/moderationConfig.js";
import {
  getSessionModerationStrikes,
  incrementSessionModerationStrikes,
} from "../utils/moderationStrikes.js";
import {
  logModerationBlock,
  scanConversationContext,
  scanMessage,
} from "../utils/messageModeration.js";
import { chatMessagePreview, normalizeChatContent } from "../utils/chatMessagePreview.js";
import {
  chatCardKind,
  notifyTelegramChatRoomCreated,
  notifyTelegramInvoiceRequested,
} from "../utils/telegramNotify.js";

type AckFn = (response: Record<string, unknown>) => void;

/** True only when a real orders row exists (created after payment is confirmed). */
async function orderExists(orderId: number): Promise<boolean> {
  if (!Number.isFinite(orderId) || orderId <= 0) return false;
  const pool = await db();
  const { rows } = await pool.query<{ id: number }>(
    `SELECT id FROM orders WHERE id = $1 LIMIT 1`,
    [orderId],
  );
  return rows.length > 0;
}

/** Mobile sends app_role: customer | vendor — maps to participant row buyer | seller. */
function parseAppRoleToParticipant(payload: unknown): ParticipantRole | null {
  if (payload == null || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  const raw = String(p.app_role ?? p.appRole ?? "").toLowerCase();
  if (raw === "vendor" || raw === "seller") return "seller";
  if (raw === "customer" || raw === "buyer") return "buyer";
  return null;
}

async function assertMatchingAppRole(
  room_id: string,
  userId: number,
  payload: Record<string, unknown>,
  ack: unknown
): Promise<boolean> {
  const required = parseAppRoleToParticipant(payload);
  if (!required) {
    respond(ack, {
      success: false,
      result: null,
      message: "app_role is required (customer or vendor)",
      error: "missing_app_role",
    });
    return false;
  }
  const actual = await chatModel.getParticipantRole(room_id, userId);
  if (!actual) {
    respond(ack, {
      success: false,
      result: null,
      message: "Not a participant",
      error: "forbidden",
    });
    return false;
  }
  if (actual === "admin") return true;
  if (actual !== required) {
    respond(ack, {
      success: false,
      result: null,
      message: "Use buyer mode or seller mode that matches this conversation",
      error: "role_context_mismatch",
    });
    return false;
  }
  return true;
}

function respond(ack: unknown, payload: Record<string, unknown>): void {
  if (typeof ack === "function") {
    (ack as AckFn)(payload);
  }
}

function parsePositiveInt(value: unknown): number | null {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseInt(value, 10)
        : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

export async function handleCreateRoom(
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack?: unknown
): Promise<void> {
  const shop_id = parsePositiveInt(payload.shop_id ?? payload.shopId);
  let order_id = parsePositiveInt(payload.order_id);
  let recipient_id = parsePositiveInt(payload.recipient_id);
  let counterpart_name = "";
  const initiator_role = (payload.initiator_role as ParticipantRole) ?? "buyer";
  const recipient_role = (payload.recipient_role as ParticipantRole) ?? "seller";

  if (shop_id && !recipient_id) {
    const shop = await chatModel.getShopOwnerId(shop_id);
    if (!shop) {
      respond(ack, {
        success: false,
        result: null,
        message: "Shop not found",
        error: "shop_not_found",
      });
      return;
    }
    recipient_id = shop.ownerId;
    counterpart_name = shop.shopName;
  }

  if ((!order_id && !shop_id) || !recipient_id) {
    respond(ack, {
      success: false,
      result: null,
      message: "shop_id or order_id and recipient_id are required",
      error: "invalid_payload",
    });
    return;
  }
  if (recipient_id === userId) {
    respond(ack, {
      success: false,
      result: null,
      message: "recipient must differ from initiator",
      error: "invalid_recipient",
    });
    return;
  }

  const existingId = shop_id && !order_id
    ? await chatModel.findRoomForUsers(userId, recipient_id)
    : await chatModel.findRoomForOrderAndUsers(order_id as number, userId, recipient_id);
  if (existingId) {
    const room = await chatModel.getRoomById(existingId);
    const name =
      counterpart_name ||
      (await chatModel.getCounterpartName(existingId, userId, initiator_role));
    respond(ack, {
      success: true,
      result: { room: room ? { ...room, counterpart_name: name } : room, existing: true },
      message: shop_id && !order_id ? "Room already exists with this vendor" : "Room already exists for this order",
    });
    if (room) {
      nsp.to(`user:${recipient_id}`).emit("room_created", { room, existing: true });
    }
    return;
  }

  const room = await chatModel.createRoom({
    order_id: order_id ?? 0,
    initiator: userId,
    participants: [
      { user_id: userId, role: initiator_role },
      { user_id: recipient_id, role: recipient_role },
    ],
  });
  const name =
    counterpart_name ||
    (await chatModel.getCounterpartName(room.id, userId, initiator_role));

  respond(ack, {
    success: true,
    result: { room: { ...room, counterpart_name: name }, existing: false },
    message: "Room created",
  });

  notifyTelegramChatRoomCreated({
    roomId: room.id,
    initiatorId: userId,
    recipientId: recipient_id,
    shopId: shop_id,
    orderId: order_id,
    source: "socket:create_room",
  });

  nsp.to(`user:${recipient_id}`).emit("room_created", { room, existing: false });
  const recipientAppRole = appRoleToNotificationRole(recipient_role) ?? "vendor";
  void (async () => {
    const title = "New chat";
    const message = shop_id && !order_id
      ? "A customer started a chat with your shop."
      : "A new chat was opened for your order.";
    await createAndEmitNotification({
      recipientId: recipient_id,
      title,
      message,
      sourceType: "chat",
      sourceId: order_id ?? shop_id ?? 0,
      role: recipientAppRole,
    });
    const { rows } = await (await db()).query<{ devicetoken: string | null }>(
      `SELECT devicetoken FROM users WHERE id = $1`,
      [recipient_id],
    );
    const token = rows[0]?.devicetoken;
    if (!hasDeviceTokens(token)) return;
    await sendFcmForActivities(
      token,
      "New Chat Started",
      shop_id && !order_id
        ? "A customer started a chat with your shop. Open DeeDyte to reply."
        : "A new chat has been started regarding your order. Open DeeDyte to view the conversation.",
      null,
      {
        type: "chat",
        room_id: room.id,
        room_name: name || "Chat",
        role: recipientAppRole,
        ...(order_id ? { order_id } : {}),
      },
    );
  })();
}

export async function handleCreateMessage(
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack?: unknown
): Promise<void> {
  const room_id =
    typeof payload.room_id === "string"
      ? payload.room_id
      : payload.room_id != null
        ? String(payload.room_id)
        : "";
  const type = payload.type as "text" | "image" | "file" | "system";
  const allowed = ["text", "image", "file", "system"] as const;
  if (!room_id || !allowed.includes(type)) {
    respond(ack, {
      success: false,
      result: null,
      message: "room_id and valid type are required",
      error: "invalid_payload",
    });
    return;
  }

  const roleOk = await assertMatchingAppRole(room_id, userId, payload, ack);
  if (!roleOk) return;

  const content = normalizeChatContent(payload.content);

  if (type === "text" && content) {
    const strikes = getSessionModerationStrikes(userId, room_id);

    const single = scanMessage(content);
    if (!single.isAllowed) {
      incrementSessionModerationStrikes(userId, room_id);
      logModerationBlock({
        userId,
        roomId: room_id,
        violations: single.violations,
        severityScore: single.severityScore ?? 0,
        preview: content,
        context: false,
      });
      respond(ack, {
        success: false,
        result: {
          violations: single.violations,
          severityScore: single.severityScore,
        },
        message:
          "This message cannot be sent because it may contain contact details or off-platform requests.",
        error: "message_moderation_failed",
      });
      return;
    }

    const recent = await chatModel.listRecentTextFromSender(
      room_id,
      userId,
      MODERATION_CONFIG.HISTORY_MAX_MESSAGES,
    );
    const prevTexts = recent
      .map((r: { content: string | null; created_at: Date }) =>
        String(r.content ?? "").trim(),
      )
      .filter((t: string) => t.length > 0);
    const prevTs = recent.map((r: { content: string | null; created_at: Date }) =>
      new Date(r.created_at).getTime(),
    );
    const ctx = scanConversationContext(content, prevTexts, {
      messageTimestamps: prevTs,
      now: Date.now(),
      sessionBlockCount: strikes,
    });
    if (!ctx.isAllowed) {
      incrementSessionModerationStrikes(userId, room_id);
      logModerationBlock({
        userId,
        roomId: room_id,
        violations: ctx.violations,
        severityScore: ctx.severityScore ?? 0,
        riskScore: ctx.riskScore ?? 0,
        preview: content,
        context: true,
      });
      respond(ack, {
        success: false,
        result: {
          violations: ctx.violations,
          severityScore: ctx.severityScore,
          fromContext: true,
        },
        message:
          "This message cannot be sent because it may contain contact details or off-platform requests.",
        error: "message_moderation_failed",
      });
      return;
    }
  }

  const message = await chatModel.createMessage({
    room_id,
    sender: userId,
    type,
    content,
  });

  respond(ack, {
    success: true,
    result: { message },
    message: "Message sent",
  });

  if (type === "system" && chatCardKind(content) === "invoice_request") {
    notifyTelegramInvoiceRequested({
      roomId: room_id,
      senderId: userId,
      messageId: String(message.id ?? ""),
      preview: chatMessagePreview(content),
    });
  }

  const others = await chatModel.otherParticipantIds(room_id, userId);
  const room = await chatModel.getRoomById(room_id);
  const orderId = Number(room?.order_id);
  const paidOrder = await orderExists(orderId);
  const pool = await db();
  const { rows: senderRows } = await pool.query<{ name: string | null }>(
    `SELECT trim(concat_ws(' ', fname, lname)) AS name FROM users WHERE id = $1`,
    [userId],
  );
  const senderName = String(senderRows[0]?.name ?? "").trim() || "Someone";
  let contextName = "Chat";
  if (paidOrder) {
    contextName = `Order #${orderId}`;
    const { rows: orderRows } = await pool.query<{ order_name: string | null }>(
      `SELECT COALESCE(NULLIF(trim(s.name), ''), 'Order #' || o.id::text) AS order_name
       FROM orders o
       LEFT JOIN shops s ON s.id::text = trim(o.shop_id::text)
       WHERE o.id = $1
       LIMIT 1`,
      [orderId],
    );
    const named = String(orderRows[0]?.order_name ?? "").trim();
    if (named) contextName = named;
  } else {
    const counterpart = await chatModel.getCounterpartName(room_id, userId);
    if (counterpart) contextName = counterpart;
  }
  const preview = chatMessagePreview(content);
  const seen = new Set<number>();
  for (const uid of others) {
    if (seen.has(uid)) continue;
    seen.add(uid);
    nsp.to(`user:${uid}`).emit("message_created", { message });
    const participantRole = await chatModel.getParticipantRole(room_id, uid);
    const role = appRoleToNotificationRole(participantRole);
    if (role) {
      void createAndEmitNotification({
        recipientId: uid,
        title: "New message",
        message: preview,
        sourceType: "chat",
        sourceId: paidOrder ? orderId : 0,
        role,
      });
    }
    const { rows: tokenRows } = await pool.query<{ devicetoken: string | null }>(
      `SELECT devicetoken FROM users WHERE id = $1`,
      [uid],
    );
    const token = tokenRows[0]?.devicetoken;
    if (hasDeviceTokens(token)) {
      // Unpaid invoice chats have no orders row yet — open the chat room, not Order detail.
      void sendFcmForActivities(token, senderName, `${contextName}: ${preview}`, null, {
        type: paidOrder ? "order" : "message",
        room_id,
        room_name: contextName,
        role,
        ...(paidOrder ? { order_id: orderId } : {}),
      });
    }
  }
  nsp.to(`user:${userId}`).emit("message_created", { message });
}

export async function handleTyping(
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack?: unknown
): Promise<void> {
  const room_id =
    typeof payload.room_id === "string"
      ? payload.room_id
      : payload.room_id != null
        ? String(payload.room_id)
        : "";
  if (!room_id) {
    respond(ack, {
      success: false,
      result: null,
      message: "room_id is required",
      error: "invalid_payload",
    });
    return;
  }

  const roleOk = await assertMatchingAppRole(room_id, userId, payload, ack);
  if (!roleOk) return;

  respond(ack, { success: true, result: null, message: "ok" });

  const others = await chatModel.otherParticipantIds(room_id, userId);
  for (const uid of others) {
    nsp.to(`user:${uid}`).emit("user_typing", { room_id, user_id: userId });
  }
}

export async function handleGetRooms(
  userId: number,
  _nsp: Namespace,
  payload: unknown,
  ack?: unknown
): Promise<void> {
  const role = parseAppRoleToParticipant(payload);
  if (!role) {
    respond(ack, {
      success: false,
      result: null,
      message: "app_role is required (customer or vendor)",
      error: "missing_app_role",
    });
    return;
  }
  const rooms = await chatModel.listRoomsForUser(userId, role);
  const named = await Promise.all(
    (Array.isArray(rooms) ? rooms : []).map(async (room) => {
      let counterpart_name = "";
      try {
        counterpart_name = await chatModel.getCounterpartName(
          String(room.id),
          userId,
          role,
        );
      } catch {
        counterpart_name = role === "buyer" ? "Seller" : "Customer";
      }
      let shop_id: number | null = null;
      let shop_slug = "";
      try {
        const shop = await chatModel.getShopForRoom(String(room.id));
        shop_id = shop?.shopId ?? null;
        shop_slug = shop?.shopSlug ?? "";
        if (!counterpart_name && shop?.shopName) counterpart_name = shop.shopName;
      } catch {
        shop_id = null;
      }
      return { ...room, counterpart_name, shop_id, shop_slug };
    }),
  );
  respond(ack, {
    success: true,
    result: { rooms: named },
    message: "ok",
  });
}

export async function handleGetRoomMessages(
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack?: unknown
): Promise<void> {
  const room_id =
    typeof payload.room_id === "string"
      ? payload.room_id
      : payload.room_id != null
        ? String(payload.room_id)
        : "";
  const lim = parsePositiveInt(payload.limit) ?? 50;

  if (!room_id) {
    respond(ack, {
      success: false,
      result: null,
      message: "room_id is required",
      error: "invalid_payload",
    });
    return;
  }

  const roleOk = await assertMatchingAppRole(room_id, userId, payload, ack);
  if (!roleOk) return;

  const messages = await chatModel.listMessages(room_id, userId, lim);
  await chatModel.markRoomRead(room_id, userId);
  const role = parseAppRoleToParticipant(payload);
  const counterpart_name = await chatModel.getCounterpartName(room_id, userId, role);
  let shop_id: number | null = null;
  let shop_slug = "";
  try {
    const shop = await chatModel.getShopForRoom(room_id);
    shop_id = shop?.shopId ?? null;
    shop_slug = shop?.shopSlug ?? "";
  } catch {
    shop_id = null;
  }
  respond(ack, {
    success: true,
    result: { messages, counterpart_name, shop_id, shop_slug },
    message: "ok",
  });
  const others = await chatModel.otherParticipantIds(room_id, userId);
  for (const uid of others) {
    nsp.to(`user:${uid}`).emit("messages_read", { room_id, reader_id: userId });
  }
}

export async function handleMarkMessageRead(
  userId: number,
  nsp: Namespace,
  payload: Record<string, unknown>,
  ack?: unknown
): Promise<void> {
  const message_id =
    typeof payload.message_id === "string"
      ? payload.message_id
      : payload.message_id != null
        ? String(payload.message_id)
        : "";

  if (!message_id) {
    respond(ack, {
      success: false,
      result: null,
      message: "message_id is required",
      error: "invalid_payload",
    });
    return;
  }

  const pool = await db();
  const { rows: midRows } = await pool.query<{ room_id: string }>(
    `SELECT room_id AS room_id FROM chat_messages WHERE id = $1`,
    [message_id]
  );
  const rid = midRows[0]?.room_id;
  if (!rid) {
    respond(ack, {
      success: false,
      result: null,
      message: "Message not found",
      error: "not_found",
    });
    return;
  }
  const roleOk = await assertMatchingAppRole(rid, userId, payload, ack);
  if (!roleOk) return;

  const read = await chatModel.markMessageRead(message_id, userId);
  respond(ack, {
    success: true,
    result: { read },
    message: "ok",
  });
  const others = await chatModel.otherParticipantIds(rid, userId);
  for (const uid of others) {
    nsp.to(`user:${uid}`).emit("message_read", {
      room_id: rid,
      message_id,
      reader_id: userId,
    });
  }
}
