export type FlowIdentity = {
  phone: string;
  bsuid: string;
};

const sessions = new Map<string, FlowIdentity & { createdAt: number }>();
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

export function rememberFlowSession(identity: FlowIdentity): string {
  const token = `shop-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  sessions.set(token, {
    phone: identity.phone.trim(),
    bsuid: identity.bsuid.trim(),
    createdAt: Date.now(),
  });
  return token;
}

export function identityForFlowToken(token: string): FlowIdentity | null {
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() - session.createdAt > SESSION_TTL_MS) {
    sessions.delete(token);
    return null;
  }
  return { phone: session.phone, bsuid: session.bsuid };
}

export function phoneForFlowToken(token: string): string | null {
  const identity = identityForFlowToken(token);
  return identity?.phone || null;
}
