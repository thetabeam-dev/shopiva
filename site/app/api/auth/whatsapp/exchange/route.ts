import { NextRequest, NextResponse } from "next/server";

const BACKEND_URL = (process.env.NEXT_PUBLIC_BACKEND_URL || "").replace(/\/$/, "");
const COOKIE_EXPIRATION_MS = 30 * 24 * 60 * 60 * 1000;

export async function POST(request: NextRequest) {
  if (!BACKEND_URL) {
    return NextResponse.json({ ok: false, error: "Backend URL is not configured." }, { status: 500 });
  }

  let token = "";
  try {
    const body = await request.json();
    token = typeof body?.token === "string" ? body.token.trim() : "";
  } catch {
    return NextResponse.json({ ok: false, error: "This sign-in link is invalid." }, { status: 400 });
  }

  const upstream = await fetch(`${BACKEND_URL}/api/auth/whatsapp/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  const data = await upstream.json().catch(() => ({}));
  if (!upstream.ok || !data?.ok || typeof data.token !== "string") {
    return NextResponse.json(
      { ok: false, error: typeof data?.error === "string" ? data.error : "This sign-in link could not be used." },
      { status: upstream.status || 401 },
    );
  }

  const redirect = typeof data.redirect === "string" && data.redirect.startsWith("/") ? data.redirect : "/";
  const role = redirect.startsWith("/entrepreneur")
    ? "entrepreneur"
    : data.role === "entrepreneur"
      ? "entrepreneur"
      : "customer";
  const response = NextResponse.json({
    ok: true,
    role,
    redirect,
  });
  const cookie = {
    expires: new Date(Date.now() + COOKIE_EXPIRATION_MS),
    path: "/",
    sameSite: "lax" as const,
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
  };
  // The same account can buy and sell, so WhatsApp sign-in opens either shell.
  response.cookies.set("customer_secret", data.token, cookie);
  response.cookies.set("entrepreneur_secret", data.token, cookie);
  return response;
}
