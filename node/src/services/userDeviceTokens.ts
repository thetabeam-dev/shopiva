import { db } from "../config/database.js";

/** True when at least one non-empty FCM token is present. */
export function hasDeviceTokens(raw: unknown): boolean {
  return parseDeviceTokens(raw).length > 0;
}

/**
 * Normalize `users.devicetoken` (legacy string or JSONB array) into unique FCM tokens.
 */
export function parseDeviceTokens(raw: unknown): string[] {
  if (raw == null) return [];

  if (Array.isArray(raw)) {
    return [
      ...new Set(
        raw
          .map((item) => String(item ?? "").trim())
          .filter((token) => token.length > 0),
      ),
    ];
  }

  if (typeof raw === "string") {
    const s = raw.trim();
    if (!s) return [];
    if (s.startsWith("[")) {
      try {
        return parseDeviceTokens(JSON.parse(s));
      } catch {
        return [s];
      }
    }
    return [s];
  }

  return [];
}

/** Append an FCM token for a user without removing other devices' tokens. */
export async function addUserDeviceToken(
  userId: number,
  token: string | null | undefined,
): Promise<string[]> {
  const id = Number(userId);
  const fcm = String(token ?? "").trim();
  if (!(id > 0) || !fcm) return [];

  const pool = await db();
  const { rows } = await pool.query<{ devicetoken: unknown }>(
    `SELECT devicetoken FROM users WHERE id = $1`,
    [id],
  );
  if (!rows[0]) return [];

  const existing = parseDeviceTokens(rows[0].devicetoken);
  if (existing.includes(fcm)) return existing;

  const next = [...existing, fcm];
  await pool.query(
    `UPDATE users
     SET devicetoken = $1::jsonb,
         updatedat = NOW()
     WHERE id = $2`,
    [JSON.stringify(next), id],
  );
  return next;
}

export async function listUserDeviceTokens(userId: number): Promise<string[]> {
  const id = Number(userId);
  if (!(id > 0)) return [];
  const { rows } = await (await db()).query<{ devicetoken: unknown }>(
    `SELECT devicetoken FROM users WHERE id = $1`,
    [id],
  );
  return parseDeviceTokens(rows[0]?.devicetoken);
}
