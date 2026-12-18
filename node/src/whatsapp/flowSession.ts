import { db } from "../config/database.js";

export type FlowIdentity = {
  phone: string;
  bsuid: string;
};

export type FlowScreen = "WELCOME" | "SIGNUP";

export type FlowSession = FlowIdentity & {
  createdAt: number;
  screen: FlowScreen;
  customerId: string | null;
};

const sessions = new Map<string, FlowSession>();
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

function alive(session: FlowSession | undefined): session is FlowSession {
  return Boolean(session && Date.now() - session.createdAt <= SESSION_TTL_MS);
}

export async function rememberFlowSession(
  identity: FlowIdentity,
  screen: FlowScreen,
  customerId: string | null,
): Promise<string> {
  const token = `shop-${screen === "WELCOME" ? "w" : "s"}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const session: FlowSession = {
    phone: identity.phone.trim(),
    bsuid: identity.bsuid.trim(),
    createdAt: Date.now(),
    screen,
    customerId,
  };
  sessions.set(token, session);
  console.info(JSON.stringify({
    event: "whatsapp.flow_session_created",
    screen,
    existingCustomer: Boolean(customerId),
    hasPhone: Boolean(session.phone),
    hasBsuid: Boolean(session.bsuid),
  }));
  try {
    const pool = await db();
    await pool.query(
      `INSERT INTO whatsapp_flow_sessions (token, phone, bsuid, screen, customer_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, NOW() + ($6::bigint * INTERVAL '1 millisecond'))`,
      [token, session.phone, session.bsuid, screen, customerId, SESSION_TTL_MS],
    );
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_session_persist_failed",
      error: error instanceof Error ? error.message : "session persist failed",
    }));
  }
  return token;
}

export async function resolveFlowSession(token: string): Promise<FlowSession | null> {
  const cached = sessions.get(token);
  if (alive(cached)) return cached;
  if (cached) sessions.delete(token);
  try {
    const pool = await db();
    const { rows } = await pool.query<{
      phone: string;
      bsuid: string;
      screen: FlowScreen;
      customer_id: string | null;
      created_at: Date;
    }>(
      `SELECT phone, bsuid, screen, customer_id, created_at
       FROM whatsapp_flow_sessions
       WHERE token = $1 AND expires_at > NOW()
       LIMIT 1`,
      [token],
    );
    const row = rows[0];
    if (!row) return null;
    const session: FlowSession = {
      phone: row.phone,
      bsuid: row.bsuid,
      screen: row.screen,
      customerId: row.customer_id,
      createdAt: new Date(row.created_at).getTime(),
    };
    sessions.set(token, session);
    return session;
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_session_load_failed",
      error: error instanceof Error ? error.message : "session load failed",
    }));
    return null;
  }
}

export async function identityForFlowToken(token: string): Promise<FlowIdentity | null> {
  const session = await resolveFlowSession(token);
  return session ? { phone: session.phone, bsuid: session.bsuid } : null;
}

export async function phoneForFlowToken(token: string): Promise<string | null> {
  const identity = await identityForFlowToken(token);
  return identity?.phone || null;
}

export async function rememberRegisteredCustomer(token: string, customerId: string): Promise<void> {
  const session = await resolveFlowSession(token);
  if (!session) return;
  session.customerId = customerId;
  session.screen = "WELCOME";
  sessions.set(token, session);
  try {
    const pool = await db();
    await pool.query(
      `UPDATE whatsapp_flow_sessions
       SET customer_id = $2, screen = 'WELCOME'
       WHERE token = $1`,
      [token, customerId],
    );
  } catch (error) {
    console.error(JSON.stringify({
      event: "whatsapp.flow_session_update_failed",
      error: error instanceof Error ? error.message : "session update failed",
    }));
  }
}
