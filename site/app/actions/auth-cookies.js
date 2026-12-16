"use server";

import { cookies } from "next/headers";

const COOKIE_EXPIRATION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Sets auth JWT cookie (readable by JS for Bearer calls to Node).
 * The JWT itself is not role-bound, so when `role` is omitted (general login)
 * the same token is stored for both the customer and entrepreneur sessions.
 * @param {string} data - JWT value
 * @param {number} [role] - 0 = customer, 1 = entrepreneur; omit to set both
 */
export async function setNewCookie(data, role) {
  const cookieStore = cookies();
  const cookieNames =
    role === 0
      ? ["customer_secret"]
      : role === 1
        ? ["entrepreneur_secret"]
        : ["customer_secret", "entrepreneur_secret"];
  const expiresAt = new Date(Date.now() + COOKIE_EXPIRATION_MS);
  const results = cookieNames.map((cookieName) =>
    cookieStore.set(cookieName, data, {
      expires: expiresAt,
      path: "/",
      sameSite: "lax",
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
    }),
  );
  return JSON.stringify(results.length === 1 ? results[0] : results);
}
