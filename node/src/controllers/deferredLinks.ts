import type { Request, Response } from "express";
import { createDeferredLink, resolveDeferredLink } from "../services/deferredLinks.js";

const WINDOW_MS = 10 * 60 * 1000;
const CREATE_MAX = 20;
const RESOLVE_MAX = 10;
const hits = new Map<string, number[]>();

function clientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0]!.trim();
  return req.ip || req.socket.remoteAddress || "unknown";
}

export function deferredLinkRateLimited(key: string, max: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

export function resetDeferredLinkRateLimit(): void {
  hits.clear();
}

export async function CreateDeferredLinkController(req: Request, res: Response): Promise<void> {
  if (deferredLinkRateLimited(`create:${clientIp(req)}`, CREATE_MAX)) {
    res.status(429).json({ success: false, error: "Too many install links. Try again later." });
    return;
  }
  try {
    const created = await createDeferredLink({
      destination: req.body?.destination,
      source: req.body?.source,
      platform: req.body?.platform,
    });
    if (!created.success) {
      res.status(created.status).json({ success: false, error: created.error });
      return;
    }
    res.status(200).json(created);
  } catch (error) {
    console.error(JSON.stringify({
      event: "deferred_link_create_failed",
      error: error instanceof Error ? error.message : "create failed",
    }));
    res.status(500).json({ success: false, error: "Could not create the install link." });
  }
}

export async function ResolveDeferredLinkController(req: Request, res: Response): Promise<void> {
  if (deferredLinkRateLimited(`resolve:${clientIp(req)}`, RESOLVE_MAX)) {
    res.status(429).json({ success: false, error: "Too many install-link attempts. Try again later." });
    return;
  }
  try {
    const resolved = await resolveDeferredLink(req.body?.token);
    if (!resolved.success) {
      res.status(resolved.status).json({ success: false, error: resolved.error });
      return;
    }
    res.status(200).json(resolved);
  } catch (error) {
    console.error(JSON.stringify({
      event: "deferred_link_resolve_failed",
      error: error instanceof Error ? error.message : "resolve failed",
    }));
    res.status(500).json({ success: false, error: "Could not open the install link." });
  }
}
