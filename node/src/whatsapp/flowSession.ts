const sessions = new Map<string, { phone: string; createdAt: number }>();
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

export function rememberFlowSession(phone: string): string {
  const token = `shop-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  sessions.set(token, { phone, createdAt: Date.now() });
  return token;
}

export function phoneForFlowToken(token: string): string | null {
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() - session.createdAt > SESSION_TTL_MS) {
    sessions.delete(token);
    return null;
  }
  return session.phone;
}
