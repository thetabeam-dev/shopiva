/**
 * Live order, return, and dispute updates for the site.
 * Uses the same socket events the mobile app listens to, then asks the
 * open page to reload that record.
 */
"use client";

import { io } from "socket.io-client";
import { connectChatSocket } from "./chatSocket";
import { getCookie } from "../reusables/shopBackendAuth";

export const ACTIVITY_UPDATE_EVENT = "site-activity-update";

/** Same order events the app applies to its order list and detail. */
const ORDER_SOCKET_EVENTS = [
  "unpaid_order",
  "payment_received",
  "order_acceptance",
  "order_processing",
  "order_shipping",
  "order_shipping_updated",
  "order_ready_for_pickup",
  "order_out_for_delivery",
  "order_delivered",
  "order_confirmed",
  "order_release_funds",
  "order_completed",
  "order_cancelled",
];

/** Same return events the app applies to its return list and detail. */
const RETURN_SOCKET_EVENTS = [
  "return_acceptance",
  "return_processing",
  "return_shipping",
  "return_out_for_delivery",
  "return_delivered",
  "return_confirmed",
  "return_cancelled",
];

/** Same dispute events the app applies to disputes and the related order. */
const DISPUTE_SOCKET_EVENTS = ["raise_dispute", "dispute_acceptance", "dispute_escalation"];

/** @type {import("socket.io-client").Socket | null} */
let vendorSocket = null;
/** @type {Promise<import("socket.io-client").Socket | null> | null} */
let vendorConnect = null;

function backendUrl() {
  const raw =
    (typeof process !== "undefined" && process.env.NEXT_PUBLIC_BACKEND_URL) ||
    (typeof process !== "undefined" && process.env.NEXT_PUBLIC_API_URL) ||
    "";
  return String(raw).trim().replace(/\/$/, "");
}

/** @param {string[]} kinds */
function publish(kinds) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(ACTIVITY_UPDATE_EVENT, { detail: { kinds } }));
}

/** @param {string} event */
function kindsForEvent(event) {
  if (ORDER_SOCKET_EVENTS.includes(event)) return ["order"];
  if (RETURN_SOCKET_EVENTS.includes(event)) return ["return"];
  if (DISPUTE_SOCKET_EVENTS.includes(event)) return ["dispute", "order"];
  return null;
}

/** @param {import("socket.io-client").Socket} socket */
function bindDomainListeners(socket) {
  if (!socket || socket.__siteActivityBound) return;
  socket.__siteActivityBound = true;
  socket.onAny((event) => {
    const kinds = kindsForEvent(String(event || ""));
    if (kinds) publish(kinds);
  });
}

async function connectCustomerSocket() {
  const socket = await connectChatSocket();
  if (socket) bindDomainListeners(socket);
  return socket;
}

async function connectVendorSocket() {
  if (vendorSocket?.connected) {
    bindDomainListeners(vendorSocket);
    return vendorSocket;
  }
  if (vendorConnect) return vendorConnect;

  vendorConnect = (async () => {
    const token = getCookie("entrepreneur_secret");
    const base = backendUrl();
    if (!token || !base) return null;
    if (!vendorSocket) {
      vendorSocket = io(base, {
        autoConnect: false,
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionAttempts: 5,
        auth: { token },
      });
      bindDomainListeners(vendorSocket);
    } else {
      vendorSocket.auth = { token };
    }
    if (!vendorSocket.connected) {
      await new Promise((resolve) => {
        const done = () => {
          vendorSocket?.off("connect", done);
          vendorSocket?.off("connect_error", done);
          resolve(undefined);
        };
        vendorSocket.on("connect", done);
        vendorSocket.on("connect_error", done);
        vendorSocket.connect();
      });
    }
    if (!vendorSocket?.connected) return null;
    bindDomainListeners(vendorSocket);
    return vendorSocket;
  })();

  const socket = await vendorConnect;
  vendorConnect = null;
  return socket;
}

/**
 * Opens every signed-in socket and starts forwarding order, return, and dispute events.
 * A customer cookie and a vendor cookie can both be present, so both rooms are joined.
 * @param {"customer"|"entrepreneur"} [role]
 */
export async function ensureActivitySocket(role) {
  if (role === "entrepreneur") return connectVendorSocket();
  if (role === "customer") return connectCustomerSocket();
  const [customer, vendor] = await Promise.all([connectCustomerSocket(), connectVendorSocket()]);
  return customer || vendor;
}

/** Connect whichever signed-in sockets are available on this page. */
export async function startActivitySockets() {
  return ensureActivitySocket();
}

/**
 * Emit a vendor order event on the entrepreneur socket and wait for the ack.
 * @param {string} event
 * @param {Record<string, unknown>} [payload]
 */
export async function emitVendorSocketAck(event, payload = {}) {
  const socket = await connectVendorSocket();
  if (!socket?.connected) {
    return {
      success: false,
      message: "Order updates are unavailable. Sign in again and try once more.",
      result: null,
    };
  }

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve({ success: false, message: "Order update timed out. Try again.", result: null });
    }, 20000);
    socket.emit(event, payload, (ack) => {
      clearTimeout(timer);
      resolve(
        ack && typeof ack === "object"
          ? ack
          : { success: false, message: "Unexpected order response.", result: null },
      );
    });
  });
}
