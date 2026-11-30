import { BASE_PATH } from "@/lib/base-path";

/** Server-only configuration. Missing values fail closed: no default backend URL, no default signing secret. */

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const isProd = process.env.NODE_ENV === "production";

/** ORDS base, e.g. https://host/ords/wksp_gcode2/v1 (no trailing slash). Never exposed to the browser. */
export function ordsBaseUrl(): string {
  return required("ORDS_BASE_URL").replace(/\/+$/, "");
}

/** Signs the onboarding ticket cookie. At least 32 characters. */
export function authSecret(): string {
  const secret = required("AUTH_SECRET");
  if (secret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  return secret;
}

/** Public origin of this app. Used for the Origin check and for links in emails (never taken from the request). */
/** siteOrigin() plus the base path: the app's public root, for links that leave the app (emails, payment returns, share links). */
export function siteUrl(): string {
  return `${siteOrigin()}${BASE_PATH}`;
}

/**
 * gcode.in's shared sign-in (e.g. https://uat.gcode.in). When set, Advisory's own sign-in and sign-up send people
 * there instead, so there is one login for every GCODE app. Unset (local development), Advisory's forms are used.
 */
export function sharedAuthUrl(): string | null {
  const value = process.env.SHARED_AUTH_URL;
  return value ? value.replace(/\/+$/, "") : null;
}

/** Where gcode.in's sign-in should send people back to: this app's path, with the base path. */
export function sharedAuthHref(page: "sign-in" | "sign-up", appPath: string): string | null {
  return sharedAuthPage(`/${page}?redirect=${encodeURIComponent(`${BASE_PATH}${appPath}`)}`);
}

/** A page on gcode.in's shared auth (e.g. "/forgot-password"), or null when it isn't configured. */
export function sharedAuthPage(pathAndQuery: string): string | null {
  const base = sharedAuthUrl();
  return base ? `${base}${pathAndQuery}` : null;
}

export function siteOrigin(): string {
  return new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").origin;
}
