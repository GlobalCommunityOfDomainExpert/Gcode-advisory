import { cookies } from "next/headers";
import { isProd } from "./env";
import { verifyToken } from "../../server/auth/token";

/**
 * One session for all of GCODE: gcode.in's sign-in, /events and /advisory share this cookie (same host, path "/").
 * The token is AUTH_PKG's format whichever app issued it, and each app verifies it with AUTH_SECRET.
 */
const SESSION_COOKIE = "gcode_session";

export interface Session {
  token: string;
  userId: string;
  roleName: string;
  fullName: string;
  email?: string;
}

const now = () => Math.floor(Date.now() / 1000);

/**
 * The signature is checked here with AUTH_SECRET (the same value gcode.in and Gcode-Events use): a forged or expired
 * cookie ends the session before any query. The browser never holds the token.
 */
async function claimsOf(token: string) {
  const v = await verifyToken(token);
  return v ? { userId: v.userId, roleName: v.role, fullName: v.fullName, email: v.email, exp: v.exp } : null;
}

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const claims = await claimsOf(token);
  if (!claims || (claims.exp !== undefined && claims.exp <= now())) return null;
  return { token, userId: claims.userId, roleName: claims.roleName, fullName: claims.fullName, email: claims.email };
}

export async function clearSession(): Promise<void> {
  // Expire with the same attributes the cookie was set with. A bare delete() omits `Secure`, and browsers ignore
  // that for a Secure (and `__Host-`) cookie, so sign-out would silently do nothing.
  (await cookies()).set(SESSION_COOKIE, "", { httpOnly: true, secure: isProd, sameSite: "lax", path: "/", maxAge: 0 });
}
