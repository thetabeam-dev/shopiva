import {
  isTrustedMetaOrigin,
  parseEmbeddedSignupMessage,
  resolveWabaId,
} from "./event-validation.js";

const SESSION_INFO_GRACE_MS = 8_000;

/**
 * Coordinates OAuth code callback + WA_EMBEDDED_SIGNUP message event (order not guaranteed).
 * State is held in memory only — never localStorage/sessionStorage.
 */
export function createEmbeddedSignupCoordinator(options) {
  let pending = {};
  let submitted = false;
  let graceTimer = null;
  let listening = false;

  const clearGrace = () => {
    if (graceTimer) {
      clearTimeout(graceTimer);
      graceTimer = null;
    }
  };

  const trySubmit = () => {
    if (submitted || !pending.code) return;

    const hasSessionHint = Boolean(
      pending.wabaId || pending.phoneNumberId || pending.event,
    );

    if (!hasSessionHint) {
      if (!graceTimer) {
        graceTimer = setTimeout(() => {
          graceTimer = null;
          if (submitted || !pending.code) return;
          options.onCodeOnlyTimeout?.({ ...pending });
          submitted = true;
          options.onReadyToSubmit({
            code: pending.code,
            wabaId: pending.wabaId,
            phoneNumberId: pending.phoneNumberId,
            businessId: pending.businessId,
            event: pending.event,
          });
        }, options.graceMs ?? SESSION_INFO_GRACE_MS);
      }
      return;
    }

    clearGrace();
    submitted = true;
    options.onReadyToSubmit({
      code: pending.code,
      wabaId: pending.wabaId,
      phoneNumberId: pending.phoneNumberId,
      businessId: pending.businessId,
      event: pending.event,
    });
  };

  const ingestMessage = (origin, data) => {
    if (!isTrustedMetaOrigin(origin)) return;

    const parsed = parseEmbeddedSignupMessage(data);
    if (parsed.kind === "ignored") return;

    options.onEvent?.(parsed);

    if (parsed.kind === "finish") {
      pending = {
        ...pending,
        wabaId: resolveWabaId(parsed.data) ?? pending.wabaId,
        phoneNumberId: parsed.data.phone_number_id ?? pending.phoneNumberId,
        businessId: parsed.data.business_id ?? pending.businessId,
        event: parsed.event,
      };
      trySubmit();
    }
  };

  const handleMessage = (event) => {
    ingestMessage(event.origin, event.data);
  };

  const setAuthorizationCode = (code) => {
    if (!code || submitted) return;
    pending = { ...pending, code };
    trySubmit();
  };

  const start = () => {
    if (listening || typeof window === "undefined") return;
    window.addEventListener("message", handleMessage);
    listening = true;
  };

  const stop = () => {
    if (typeof window !== "undefined" && listening) {
      window.removeEventListener("message", handleMessage);
    }
    listening = false;
    clearGrace();
  };

  const reset = () => {
    clearGrace();
    pending = {};
    submitted = false;
  };

  return {
    start,
    stop,
    reset,
    setAuthorizationCode,
    ingestMessage,
    getPending: () => ({ ...pending }),
    hasSubmitted: () => submitted,
  };
}
