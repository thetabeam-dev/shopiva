import { db } from "../config/database.js";
import { sendFcmForActivities } from "./firebaseConfig.js";

export async function pushWalletFcm(userId: number, title: string, body: string) {
  const id = Number(userId);
  if (!Number.isFinite(id) || id <= 0) return;
  const { rows } = await (await db()).query<{ devicetoken: unknown }>(
    `SELECT devicetoken FROM users WHERE id = $1`,
    [id]
  );
  await sendFcmForActivities(rows[0]?.devicetoken, title, body, null, { type: "wallet" });
}

export function nairaLabel(amount: number) {
  const value = Number.isFinite(amount) ? amount : 0;
  return `₦${value.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
