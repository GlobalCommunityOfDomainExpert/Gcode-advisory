import { SignJWT, jwtVerify } from "jose";

/**
 * The GCODE session token, same shape as AUTH_PKG.generate_jwt (iss GCODE, aud GCODE_FRONTEND, HS256, sub = user id, role, full_name),
 * the way Gcode-Events signs it. One token works on gcode.in, /events and /advisory, and AUTH_PKG.get_verified_user_id still accepts it,
 * as long as the signing secret (AUTH_SECRET here) is the key AUTH_PKG holds.
 */
export const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7;

export interface TokenUser {
  /** USER_ID is 30-40 digits (sys_guid): always a string. */
  userId: string;
  /** GCODE_ROLES.ROLE_NAME upper-cased, or "NONE" before a role is chosen. */
  role: string;
  fullName: string;
  email?: string;
}

export interface VerifiedToken extends TokenUser {
  exp?: number;
}

export async function signToken(user: TokenUser, secret: Uint8Array): Promise<string> {
  return new SignJWT({
    role: user.role,
    // `name` for Events' own reads, `full_name` is what AUTH_PKG writes and reads
    name: user.fullName,
    full_name: user.fullName,
    ...(user.email && { email: user.email }),
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("GCODE")
    .setAudience("GCODE_FRONTEND")
    .setSubject(user.userId)
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_TTL_SECONDS}s`)
    .sign(secret);
}

/** Signature, issuer, audience and expiry all checked (no leeway, like AUTH_PKG). Null for anything else. */
export async function verifyToken(token: string | undefined, secret: Uint8Array): Promise<VerifiedToken | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"], issuer: "GCODE", audience: "GCODE_FRONTEND" });
    if (!payload.sub) return null;
    return {
      userId: String(payload.sub),
      role: typeof payload.role === "string" ? payload.role : "NONE",
      fullName: typeof payload.full_name === "string" ? payload.full_name : typeof payload.name === "string" ? payload.name : "",
      ...(typeof payload.email === "string" && { email: payload.email }),
      ...(typeof payload.exp === "number" && { exp: payload.exp }),
    };
  } catch {
    return null;
  }
}
