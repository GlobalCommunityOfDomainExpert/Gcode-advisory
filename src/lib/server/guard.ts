import { NextResponse } from "next/server";
import { isAllowedOrigin } from "./env";

/** The caller's address. x-forwarded-for is only trustworthy behind a proxy that overwrites it; set that up at the edge. */
export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export const fail = (error: string, status = 400) => json({ error }, status);

/**
 * Same-origin only: the Origin header must be a site Advisory is served on (see isAllowedOrigin), and Sec-Fetch-Site,
 * which the browser sets and pages can't change, must not say cross-site.
 */
export function checkOrigin(request: Request): NextResponse | null {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  return !isAllowedOrigin(origin) || (fetchSite && fetchSite !== "same-origin") ? fail("Request blocked.", 403) : null;
}

export const isResponse = (v: unknown): v is NextResponse => v instanceof NextResponse;

export const str = (v: unknown): string => (typeof v === "string" ? v : "");
