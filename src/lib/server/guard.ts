import { NextResponse } from "next/server";
import { isAllowedOrigin } from "./env";
import { hit, type LimitResult } from "./rate-limit";

const DEFAULT_MAX_BODY_BYTES = 8 * 1024;

/** The caller's address. x-forwarded-for is only trustworthy behind a proxy that overwrites it; set that up at the edge. */
export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export const fail = (error: string, status = 400) => json({ error }, status);

function tooMany(limit: LimitResult): NextResponse {
  return json({ error: "Too many attempts. Please wait a few minutes and try again." }, 429, {
    "Retry-After": String(limit.retryAfterSeconds),
  });
}

/** Applies every limit; returns a 429 response for the first one exceeded, otherwise null. */
export async function limited(rules: [key: string, max: number, windowSeconds: number][]): Promise<NextResponse | null> {
  for (const [key, max, windowSeconds] of rules) {
    const result = await hit(key, max, windowSeconds);
    if (!result.allowed) return tooMany(result);
  }
  return null;
}

/**
 * Same-origin only: the Origin header must be a site Advisory is served on (see isAllowedOrigin), and Sec-Fetch-Site,
 * which the browser sets and pages can't change, must not say cross-site.
 */
export function checkOrigin(request: Request): NextResponse | null {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  return !isAllowedOrigin(origin) || (fetchSite && fetchSite !== "same-origin") ? fail("Request blocked.", 403) : null;
}

/**
 * Gate for every state-changing auth request, run before anything else:
 *  - same-origin only: the Origin header must be one of our sites and Sec-Fetch-Site must not say cross-site. With
 *    SameSite=Lax cookies this closes CSRF
 *  - JSON content type only, so a plain HTML form can't post here
 *  - a small body, parsed safely
 */
export async function readJson(request: Request, maxBytes = DEFAULT_MAX_BODY_BYTES): Promise<Record<string, unknown> | NextResponse> {
  const blocked = checkOrigin(request);
  if (blocked) return blocked;
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return fail("Unsupported request.", 415);

  const text = await request.text();
  if (text.length > maxBytes) return fail("Request too large.", 413);
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : fail("Invalid request.");
  } catch {
    return fail("Invalid request.");
  }
}

export const isResponse = (v: unknown): v is NextResponse => v instanceof NextResponse;

export const str = (v: unknown): string => (typeof v === "string" ? v : "");
