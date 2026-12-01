import { authSecret, directDb } from "./env";
import { ords, type OrdsResult } from "./ords";
import * as accounts from "../../server/auth/accounts";
import { signToken, type TokenUser } from "../../server/auth/token";
import type { Queryable } from "../../infrastructure/database/types";

/**
 * The account calls the auth routes make (sign-in, sign-up, email code, role, password reset), on one of two backends:
 *
 *  - DB_DIRECT=true: the account rules run here as SQL on the same tables (src/server/auth/accounts.ts), the way Gcode-Events does, and the
 *    session token is signed here with AUTH_SECRET in AUTH_PKG's token format.
 *  - otherwise: AUTH_PKG through ORDS, as before.
 *
 * Both answer with the same shape and the same messages, so the routes do not know which one ran.
 */

async function inTransaction<T>(work: (tx: Queryable) => Promise<accounts.AccountResult<T>>): Promise<OrdsResult<T>> {
  try {
    const { getDatabase } = await import("../../infrastructure/database");
    const db = await getDatabase();
    // everything commits together, or not at all (a code row is never kept when its email fails to send)
    return await db.transaction(work);
  } catch (err) {
    console.error("[auth-backend]", err);
    const code = (err as { code?: string }).code;
    return { ok: false, status: code === "CONNECTION_FAILED" || code === "CONFIG_INVALID" ? 502 : 500, message: code === "CONNECTION_FAILED" ? "backend unreachable" : "Internal Server Error" };
  }
}

const sign = (user: TokenUser) => signToken(user, new TextEncoder().encode(authSecret()));

export const authBackend = {
  signIn(email: string, passwordHash: string): Promise<OrdsResult<accounts.SignedIn>> {
    if (directDb()) return inTransaction((tx) => accounts.signIn(tx, sign, email, passwordHash));
    return ords<accounts.SignedIn>("/auth/sign-in", { body: { email, password: passwordHash } });
  },

  signUp(input: { email: string; fullName: string; phone: string; passwordHash: string }): Promise<OrdsResult<{ message?: string }>> {
    if (directDb()) return inTransaction((tx) => accounts.signUp(tx, input));
    return ords<{ message?: string }>("/auth/sign-up", { body: { email: input.email, full_name: input.fullName, phone: input.phone, password: input.passwordHash } });
  },

  verifyOtp(email: string, code: string): Promise<OrdsResult<unknown>> {
    if (directDb()) return inTransaction((tx) => accounts.verifyOtp(tx, email, code));
    return ords("/auth/verify-otp", { body: { email, otp_code: code, purpose: "REGISTRATION" } });
  },

  selectStakeholder(email: string, role: string): Promise<OrdsResult<{ token?: string }>> {
    if (directDb()) return inTransaction((tx) => accounts.selectRole(tx, sign, email, role));
    return ords<{ token?: string }>("/auth/select-stakeholder", { body: { email, role_name: role } });
  },

  forgotPassword(email: string, origin: string): Promise<OrdsResult<unknown>> {
    if (directDb()) return inTransaction((tx) => accounts.requestPasswordReset(tx, email, origin));
    return ords("/auth/forgot-password", { body: { email, origin } });
  },

  resetPassword(token: string, passwordHash: string): Promise<OrdsResult<unknown>> {
    if (directDb()) return inTransaction((tx) => accounts.resetPassword(tx, token, passwordHash));
    return ords("/auth/reset-password", { body: { token, new_password: passwordHash } });
  },
};
