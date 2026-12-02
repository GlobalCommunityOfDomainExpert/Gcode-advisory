import { randomBytes, randomInt } from "node:crypto";
import type { Queryable } from "../../infrastructure/database/types";
import type { TokenUser } from "./token";

/**
 * Accounts, ported from AUTH_PKG the way Gcode-Events did (its auth.repository/service). AUTH_PKG answers through ORDS (HTP.print), so it
 * cannot be called from here; the same rules run as SQL on the same tables (GCODE_USERS, GCODE_PENDING_USERS, GCODE_PASSWORD_RESETS).
 * Messages and status codes are AUTH_PKG's, so the routes behave the same on either backend. Email still goes through GCODE_EMAIL_API (APEX_MAIL).
 *
 * Every function takes the connection to use: pass a transaction handle when several statements must commit together.
 */

export type AccountResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };
const bad = (status: number, message: string): { ok: false; status: number; message: string } => ({ ok: false, status, message });

type Sign = (user: TokenUser) => Promise<string>;

const OTP_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
/** Like DBMS_RANDOM.STRING('X', 6): six upper-case letters and digits. */
export function generateOtp(): string {
  let otp = "";
  for (let i = 0; i < 6; i++) otp += OTP_ALPHABET[randomInt(OTP_ALPHABET.length)];
  return otp;
}

interface UserRow {
  user_id: string;
  email: string;
  full_name: string | null;
  role_id: number | null;
  role_name: string | null;
  password_hash: string | null;
  [key: string]: unknown;
}

const USER = `TO_CHAR(u.user_id) AS user_id, u.email, u.full_name, u.role_id, r.role_name, u.password_hash
  FROM gcode_users u LEFT JOIN gcode_roles r ON r.role_id = u.role_id`;

const byEmail = (db: Queryable, email: string) =>
  db.queryOne<UserRow>(`SELECT ${USER} WHERE LOWER(u.email) = LOWER(:email) FETCH FIRST 1 ROW ONLY`, { email });

const roleOf = (row: UserRow) => row.role_name?.toUpperCase() ?? "NONE";

export interface SignedIn {
  user_id: string;
  role_name: string;
  token: string;
}

export async function signIn(db: Queryable, sign: Sign, email: string, passwordHash: string): Promise<AccountResult<SignedIn>> {
  const user = await db.queryOne<UserRow>(
    `SELECT ${USER} WHERE LOWER(u.email) = LOWER(:email) AND u.password_hash = :passwordHash FETCH FIRST 1 ROW ONLY`,
    { email, passwordHash },
  );
  if (!user) return bad(401, "Invalid email or password");
  const role = roleOf(user);
  const token = await sign({ userId: user.user_id, role, fullName: user.full_name ?? "", email: user.email });
  return { ok: true, data: { user_id: user.user_id, role_name: role, token } };
}

/** Step 1 of sign-up: park the details and email a code. The account row is created when a role is chosen. */
export async function signUp(
  db: Queryable,
  input: { email: string; fullName: string; phone: string | null; passwordHash: string },
): Promise<AccountResult<{ message: string }>> {
  // One person, one account: an account with a password is signed into, an Events guest (no password) is claimed.
  const existing = await byEmail(db, input.email);
  if (existing?.password_hash) return bad(409, "Email already exists");

  const otp = generateOtp();
  await db.execute(
    `MERGE INTO gcode_pending_users t
     USING (SELECT :email AS email FROM dual) s ON (t.email = s.email)
     WHEN MATCHED THEN UPDATE SET full_name = :fullName, phone = :phone, password_hash = :passwordHash, otp_code = :otp,
       expires_at = SYSTIMESTAMP + INTERVAL '15' MINUTE, is_verified = 'N'
     WHEN NOT MATCHED THEN INSERT (email, full_name, phone, password_hash, otp_code, expires_at)
       VALUES (:email, :fullName, :phone, :passwordHash, :otp, SYSTIMESTAMP + INTERVAL '15' MINUTE)`,
    { ...input, otp },
  );
  await db.call("BEGIN gcode_email_api.send_otp_email(:email, :fullName, :otp); END;", { email: input.email, fullName: input.fullName, otp });
  return { ok: true, data: { message: "OTP sent to email" } };
}

export async function verifyOtp(db: Queryable, email: string, code: string): Promise<AccountResult<{ message: string }>> {
  const updated = await db.execute(
    `UPDATE gcode_pending_users SET is_verified = 'Y'
      WHERE email = :email AND UPPER(TRIM(otp_code)) = UPPER(TRIM(:code)) AND expires_at > SYSTIMESTAMP`,
    { email, code },
  );
  return updated > 0 ? { ok: true, data: { message: "OTP verified successfully" } } : bad(401, "Invalid or expired OTP");
}

/** Last sign-up step, or the role picker for an account that has none yet. Returns the token of the finished account. */
export async function selectRole(db: Queryable, sign: Sign, email: string, roleName: string): Promise<AccountResult<{ message: string; token: string }>> {
  const role = await db.queryOne<{ role_id: number }>("SELECT role_id FROM gcode_roles WHERE UPPER(role_name) = UPPER(:roleName)", { roleName });
  if (!role) return bad(404, "Role not found in database");

  const pending = await db.queryOne<{ email: string; full_name: string | null; phone: string | null; password_hash: string | null }>(
    "SELECT email, full_name, phone, password_hash FROM gcode_pending_users WHERE email = :email AND is_verified = 'Y'",
    { email },
  );

  let userId: string;
  if (pending) {
    const existing = await byEmail(db, email);
    if (existing) {
      if (existing.password_hash) return bad(409, "Email already exists");
      // an Events guest: complete that row, never a second account
      await db.execute(
        `UPDATE gcode_users SET password_hash = NVL(:passwordHash, password_hash), role_id = NVL(role_id, :roleId),
           full_name = NVL(full_name, :fullName), phone = NVL(phone, :phone) WHERE user_id = TO_NUMBER(:userId)`,
        { userId: existing.user_id, roleId: role.role_id, passwordHash: pending.password_hash, fullName: pending.full_name, phone: pending.phone },
      );
      userId = existing.user_id;
    } else {
      const out = await db.call<{ userId: string }>(
        `INSERT INTO gcode_users (email, full_name, phone, password_hash, role_id) VALUES (:email, :fullName, :phone, :passwordHash, :roleId)
         RETURNING TO_CHAR(user_id) INTO :userId`,
        { email: pending.email, fullName: pending.full_name ?? "User", phone: pending.phone, passwordHash: pending.password_hash, roleId: role.role_id, userId: { out: "string" } },
      );
      // a DML RETURNING bind comes back as a one-element array
      userId = String(Array.isArray(out.userId) ? out.userId[0] : out.userId);
    }
    await db.execute("DELETE FROM gcode_pending_users WHERE email = :email", { email });
  } else {
    // signed in with a password but no role yet (the route holds a verified ticket for exactly this case)
    const existing = await byEmail(db, email);
    if (!existing || existing.role_id !== null) return bad(403, "Email not verified or session expired");
    await db.execute("UPDATE gcode_users SET role_id = :roleId WHERE user_id = TO_NUMBER(:userId)", { roleId: role.role_id, userId: existing.user_id });
    userId = existing.user_id;
  }

  const user = await db.queryOne<UserRow>(`SELECT ${USER} WHERE u.user_id = TO_NUMBER(:userId)`, { userId });
  if (!user) return bad(500, "Internal Server Error");
  const token = await sign({ userId: user.user_id, role: roleOf(user), fullName: user.full_name ?? "", email: user.email });
  return { ok: true, data: { message: "Registration complete", token } };
}

const RESET_ANSWER = "If that email is registered, a reset link has been sent";

/** `origin` is the app's own origin, never a client value. Same answer whether or not the address has an account. */
export async function requestPasswordReset(db: Queryable, email: string, origin: string): Promise<AccountResult<{ message: string }>> {
  const user = await byEmail(db, email);
  if (!user) return { ok: true, data: { message: RESET_ANSWER } };

  const token = randomBytes(32).toString("hex");
  await db.execute("DELETE FROM gcode_password_resets WHERE email = :email", { email: user.email });
  await db.execute("INSERT INTO gcode_password_resets (token, email, expires_at) VALUES (:token, :email, SYSTIMESTAMP + INTERVAL '30' MINUTE)", {
    token,
    email: user.email,
  });
  await db.call("BEGIN gcode_email_api.send_reset_email(:email, :fullName, :link); END;", {
    email: user.email,
    fullName: user.full_name ?? "",
    link: `${origin}/reset-password?token=${token}`,
  });
  return { ok: true, data: { message: RESET_ANSWER } };
}

export async function resetPassword(db: Queryable, token: string, passwordHash: string): Promise<AccountResult<{ message: string }>> {
  const row = await db.queryOne<{ email: string }>("SELECT email FROM gcode_password_resets WHERE token = :token AND expires_at > SYSTIMESTAMP", { token });
  if (!row) return bad(401, "Reset link is invalid or has expired");
  await db.execute("UPDATE gcode_users SET password_hash = :passwordHash WHERE email = :email", { email: row.email, passwordHash });
  await db.execute("DELETE FROM gcode_password_resets WHERE token = :token", { token });
  return { ok: true, data: { message: "Password updated" } };
}
