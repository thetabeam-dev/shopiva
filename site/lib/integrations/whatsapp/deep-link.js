const DEFAULT_DEEP_LINK = "deedyte://whatsapp-connected";

export function getDeeDyteDeepLink() {
  return (
    (typeof process !== "undefined" &&
      process.env.NEXT_PUBLIC_DEEDYTE_DEEP_LINK?.trim()) ||
    DEFAULT_DEEP_LINK
  );
}

export function openDeeDyteApp(deepLink = getDeeDyteDeepLink()) {
  if (typeof window === "undefined") return;
  window.location.href = deepLink;
}

/** Prefer `#ticket=` so the value is not sent in access logs / Referer. */
export function readTicketFromLocation(locationLike = window.location) {
  const fromHash = new URLSearchParams(
    locationLike.hash.startsWith("#")
      ? locationLike.hash.slice(1)
      : locationLike.hash,
  ).get("ticket");
  if (fromHash?.trim()) return fromHash.trim();

  const fromQuery = new URLSearchParams(locationLike.search).get("ticket");
  return fromQuery?.trim() || null;
}

export function clearTicketFromUrl() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.hash = "";
  if (url.searchParams.has("ticket")) url.searchParams.delete("ticket");
  window.history.replaceState({}, "", `${url.pathname}${url.search}`);
}
