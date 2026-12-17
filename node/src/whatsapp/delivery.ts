const TTL_MS = 30 * 60 * 1000;

export type DeliverySession = {
  sessionId: string;
  productId: string;
  phone: string;
  createdAt: number;
  expiresAt: number;
  status: "open" | "submitted";
};

const sessions = new Map<string, DeliverySession>();

export function openDeliverySession(productId: string, phone: string, now = Date.now()): string {
  const sessionId = `delivery-${productId}-${now}`;
  sessions.set(sessionId, {
    sessionId,
    productId,
    phone,
    createdAt: now,
    expiresAt: now + TTL_MS,
    status: "open",
  });
  return sessionId;
}

function readSession(token: string, submittedProductId: string, now: number): DeliverySession | null {
  const session = sessions.get(token);
  if (!session || session.status !== "open" || session.expiresAt <= now) return null;
  if (submittedProductId && submittedProductId !== session.productId) return null;
  return session;
}

export function readDeliverySession(token: string, submittedProductId: string, now = Date.now()): DeliverySession | null {
  return readSession(token, submittedProductId, now);
}

/** Claim a session once. A second claim, a late claim, or a different product id is rejected. */
export function claimDeliverySession(token: string, submittedProductId: string, now = Date.now()): DeliverySession | null {
  const session = readSession(token, submittedProductId, now);
  if (!session) return null;
  session.status = "submitted";
  return session;
}
