/**
 * WhatsApp Embedded Signup API client.
 * Calls Express through the existing Next.js proxy (`/api/backend/*`) with cookies.
 */

const API_PROXY = "/api/backend";

async function parseJsonSafe(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function asSafeError(payload, fallbackMessage, fallbackCode) {
  if (payload && typeof payload === "object") {
    const error = payload.error;
    if (error && typeof error === "object") {
      return {
        code:
          typeof error.code === "string" && error.code.trim()
            ? error.code.trim()
            : fallbackCode,
        message:
          typeof error.message === "string" && error.message.trim()
            ? error.message.trim()
            : fallbackMessage,
      };
    }
    if (typeof payload.message === "string" && payload.message.trim()) {
      return { code: fallbackCode, message: payload.message.trim() };
    }
  }
  return { code: fallbackCode, message: fallbackMessage };
}

async function request(path, init) {
  try {
    const response = await fetch(`${API_PROXY}${path}`, {
      ...init,
      credentials: "include",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
      cache: "no-store",
    });

    const data = await parseJsonSafe(response);

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data,
        error: asSafeError(
          data,
          response.status >= 500
            ? "The DeeDyte service is temporarily unavailable. Please try again."
            : "Unable to complete this request.",
          response.status === 401 || response.status === 403
            ? "INVALID_TICKET"
            : response.status === 410
              ? "EXPIRED_TICKET"
              : "UNKNOWN",
        ),
      };
    }

    return { ok: true, status: response.status, data };
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      error: {
        code: "BACKEND_UNAVAILABLE",
        message: "Unable to reach DeeDyte. Check your connection and try again.",
      },
    };
  }
}

/** Authenticated vendor: mint a single-use connection ticket. */
export async function createConnectionTicket() {
  const result = await request("/api/whatsapp/connect-ticket", {
    method: "POST",
    body: JSON.stringify({}),
  });
  if (!result.ok || !result.data) {
    const unauthorized =
      result.status === 401 ||
      result.status === 403 ||
      result.error?.code === "UNAUTHORIZED" ||
      result.error?.code === "INVALID_TICKET";
    return {
      ok: false,
      error: result.error || {
        code: unauthorized ? "UNAUTHORIZED" : "UNKNOWN",
        message: unauthorized
          ? "Sign in to DeeDyte to connect WhatsApp Business."
          : "Could not start WhatsApp connection.",
      },
    };
  }
  return result.data;
}

export async function validateConnectionTicket(ticket) {
  const result = await request("/api/whatsapp/validate-ticket", {
    method: "POST",
    body: JSON.stringify({ ticket }),
  });
  if (!result.ok || !result.data) {
    return {
      ok: false,
      error: result.error || {
        code: "UNKNOWN",
        message: "Connection ticket could not be validated.",
      },
    };
  }
  return result.data;
}

export async function submitEmbeddedSignup(payload) {
  const result = await request("/api/whatsapp/embedded-signup", {
    method: "POST",
    body: JSON.stringify({
      ticket: payload.ticket,
      code: payload.code,
      wabaId: payload.wabaId,
      phoneNumberId: payload.phoneNumberId,
      businessId: payload.businessId,
      event: payload.event,
    }),
  });
  if (!result.ok || !result.data) {
    return {
      ok: false,
      error: result.error || {
        code: "EXCHANGE_FAILED",
        message: "WhatsApp authorization could not be completed.",
      },
    };
  }
  return result.data;
}

export async function fetchWhatsAppStatus(params = {}) {
  const query = new URLSearchParams();
  if (params.ticket) query.set("ticket", params.ticket);
  if (params.connectionId) query.set("connectionId", params.connectionId);

  const qs = query.toString();
  const result = await request(`/api/whatsapp/status${qs ? `?${qs}` : ""}`, {
    method: "GET",
  });

  if (!result.ok || !result.data) {
    return {
      ok: false,
      status: "unknown",
      error: result.error || {
        code: "UNKNOWN",
        message: "Unable to confirm WhatsApp connection status.",
      },
    };
  }
  return result.data;
}

export async function disconnectWhatsApp() {
  const result = await request("/api/whatsapp/disconnect", {
    method: "POST",
    body: JSON.stringify({}),
  });
  if (!result.ok || !result.data) {
    return {
      ok: false,
      error: result.error || {
        code: "UNKNOWN",
        message: "Could not disconnect WhatsApp Business.",
      },
    };
  }
  return result.data;
}
