import { BASE_PATH } from "../base-path";

/** Server-only configuration. Missing values fail closed: no default backend URL, no default signing secret. */

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const isProd = process.env.NODE_ENV === "production";

/** Signs the onboarding ticket cookie. At least 32 characters. */
export function authSecret(): string {
  const secret = required("AUTH_SECRET");
  if (secret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  return secret;
}

/**
 * The domains Advisory is served on (through gcode.in's /advisory proxy), so nothing has to be configured per deploy.
 * NEXT_PUBLIC_SITE_URL and ALLOWED_ORIGINS (comma-separated) add more, e.g. a Vercel preview; local development
 * allows localhost on any port.
 */
const GCODE_ORIGINS = ["https://gcode.in", "https://www.gcode.in", "https://uat.gcode.in"];
const DEFAULT_ORIGIN = "https://gcode.in";

function originOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

function configuredOrigins(): string[] {
  return [process.env.NEXT_PUBLIC_SITE_URL, ...(process.env.ALLOWED_ORIGINS ?? "").split(",")]
    .map((v) => originOf(v?.trim()))
    .filter((v): v is string => v !== null);
}

/** True for a site Advisory is actually served on. Checked before any request value is trusted as our origin. */
export function isAllowedOrigin(origin: string | null | undefined): origin is string {
  if (!origin) return false;
  if (GCODE_ORIGINS.includes(origin) || configuredOrigins().includes(origin)) return true;
  return !isProd && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

/**
 * Public origin of this app, for links that leave it (emails, payment returns, share links).
 *
 * NEXT_PUBLIC_SITE_URL wins when set. Otherwise it comes from the request: the x-gcode-origin header gcode.in's proxy
 * adds, then the browser's Origin, then the forwarded host. Only a value on the allowed list is used, so a forged
 * header can't make a reset email or payment return point at someone else's site.
 */
export async function siteOrigin(): Promise<string> {
  const configured = originOf(process.env.NEXT_PUBLIC_SITE_URL);
  if (configured) return configured;

  const { headers } = await import("next/headers");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (isProd ? "https" : "http");
  const candidates = [h.get("x-gcode-origin"), h.get("origin"), host ? `${proto}://${host.split(",")[0].trim()}` : null];
  return candidates.map(originOf).find(isAllowedOrigin) ?? DEFAULT_ORIGIN;
}

/** siteOrigin() plus the base path: the app's public root. */
export async function siteUrl(): Promise<string> {
  return `${await siteOrigin()}${BASE_PATH}`;
}

/**
 * Where gcode.in's shared sign-in and sign-up live. Empty by default: Advisory is served on the same domain
 * (uat.gcode.in/advisory), so "/sign-in" already is the shared page. Set SHARED_AUTH_URL only when running Advisory on
 * its own, e.g. locally next to the landing site on another port.
 */
export function sharedAuthUrl(): string {
  return (process.env.SHARED_AUTH_URL ?? "").replace(/\/+$/, "");
}

/** gcode.in's sign-in or sign-up, sending people back to this app's path (with the base path) afterwards. */
export function sharedAuthHref(page: "sign-in" | "sign-up", appPath: string): string {
  return sharedAuthPage(`/${page}?redirect=${encodeURIComponent(`${BASE_PATH}${appPath}`)}`);
}

/**
 * The site the visitor is actually on, for a redirect that leaves this app: gcode.in's proxy says which with
 * x-gcode-origin (trusted only for an allowed origin), otherwise the host they asked for. Unlike siteOrigin(),
 * NEXT_PUBLIC_SITE_URL is ignored, so a redirect never moves someone to a different domain than the one they are on.
 */
export async function requestOrigin(): Promise<string> {
  const { headers } = await import("next/headers");
  const h = await headers();
  const proxied = originOf(h.get("x-gcode-origin"));
  if (isAllowedOrigin(proxied)) return proxied;
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0].trim();
  const proto = h.get("x-forwarded-proto") ?? (isProd ? "https" : "http");
  return host ? `${proto}://${host}` : DEFAULT_ORIGIN;
}

/** A page on gcode.in's shared auth, e.g. "/forgot-password". */
export function sharedAuthPage(pathAndQuery: string): string {
  return `${sharedAuthUrl()}${pathAndQuery}`;
}
