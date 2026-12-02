import { cookies } from "next/headers";
import { authSecret, directDb, isProd } from "./env";
import { verifyToken } from "../../server/auth/token";

/**
 * One session for all of GCODE: gcode.in's sign-in, /events and /advisory share this cookie (same host, path "/").
 * The token is AUTH_PKG's format whichever app issued it, and ORDS verifies it on every call.
 */
const SESSION_COOKIE = "gcode_session";
const MAX_AGE = 60 * 60 * 24 * 7;

export interface Session {
  token: string;
  userId: string;
  roleName: string;
  fullName: string;
  email?: string;
}

type Claims = Omit<Session, "token"> & { exp?: number };

/**
 * Reads the JWT's claims for display and routing only. The signature is verified by the backend on every call
 * (AUTH_PKG.get_verified_user_id); the browser never holds the token, so a claim can't be forged client-side.
 */
function decode(token: string): Claims | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const payload = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    if (payload.sub === undefined || payload.sub === null) return null;
    return {
      userId: String(payload.sub),
      roleName: typeof payload.role === "string" ? payload.role : "NONE",
      // AUTH_PKG writes `full_name`; tokens from gcode.in's sign-in carry it too, plus `name`.
      fullName: typeof payload.full_name === "string" ? payload.full_name : typeof payload.name === "string" ? payload.name : "",
      email: typeof payload.email === "string" ? payload.email : undefined,
      exp: typeof payload.exp === "number" ? payload.exp : undefined,
    };
  } catch {
    return null;
  }
}

const now = () => Math.floor(Date.now() / 1000);

/**
 * With DB_DIRECT the signature is checked here, with AUTH_SECRET (the same value gcode.in and Gcode-Events use; AUTH_PKG's key is not needed): forged or
 * expired cookies end the session before any query. Through ORDS the backend does that check on every call, as before.
 */
async function claimsOf(token: string): Promise<Claims | null> {
  if (!directDb()) return decode(token);
  const v = await verifyToken(token, new TextEncoder().encode(authSecret()));
  return v ? { userId: v.userId, roleName: v.role, fullName: v.fullName, email: v.email, exp: v.exp } : null;
}

export async function setSession(token: string): Promise<boolean> {
  const claims = await claimsOf(token);
  if (!claims || (claims.exp !== undefined && claims.exp <= now())) return false;
  const maxAge = Math.min(MAX_AGE, claims.exp !== undefined ? claims.exp - now() : MAX_AGE);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge,
  });
  return true;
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
