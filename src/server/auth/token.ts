import { verifySession } from "@globalcommunityofdomainexpert/session";

/**
 * Reads the shared GCODE session token (gcode.in issues it; /events and /advisory only verify it). Verification is the shared
 * session package's: signature with AUTH_SECRET, HS256, expiry. This adds the shape Advisory's callers use.
 */
export interface VerifiedToken {
  /** USER_ID: up to 40 digits on Oracle, a uuid on Postgres. Always a string. */
  userId: string;
  /** GCODE_ROLES.ROLE_NAME upper-cased, or "NONE" before a role is chosen. */
  role: string;
  fullName: string;
  email?: string;
  /** Expiry, unix seconds. */
  exp?: number;
}

/** Null for a missing, forged, expired or malformed token. */
export async function verifyToken(token: string | undefined): Promise<VerifiedToken | null> {
  const user = await verifySession(token);
  if (!user) return null;
  return {
    userId: user.userId,
    role: user.role,
    fullName: user.fullName,
    ...(user.email !== undefined && { email: user.email }),
    ...(user.expiresAt && { exp: Math.floor(Date.parse(user.expiresAt) / 1000) }),
  };
}
