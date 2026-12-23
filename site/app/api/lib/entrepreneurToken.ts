import { NextRequest } from "next/server";

/**
 * Vendor JWT from Authorization Bearer, then the entrepreneur_secret cookie.
 * Login stores a JS-readable cookie so the browser can send Bearer when needed.
 */
export function readEntrepreneurToken(request: NextRequest): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const bearer = authHeader.substring(7).trim();
    if (bearer) return bearer;
  }
  const cookie = request.cookies.get("entrepreneur_secret")?.value?.trim();
  return cookie || null;
}
