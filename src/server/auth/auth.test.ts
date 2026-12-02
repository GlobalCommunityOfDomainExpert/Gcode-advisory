import { describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import { signToken, verifyToken } from "./token";
import { generateOtp, resetPassword, selectRole, signIn, signUp, verifyOtp } from "./accounts";

const key = new TextEncoder().encode("LOCAL_ONLY_JWT_KEY_NOT_THE_PRODUCTION_ONE");
const other = new TextEncoder().encode("another-key-another-key-another-key-0000");
const user = { userId: "124597246168821413980204890495979933564", role: "EXPERT", fullName: "Priya Sharma", email: "p@x.test" };

describe("session token", () => {
  it("round-trips in AUTH_PKG's shape, keeping a 39-digit id as a string", async () => {
    const t = await signToken(user, key);
    const claims = JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());
    expect(claims).toMatchObject({ iss: "GCODE", aud: "GCODE_FRONTEND", sub: user.userId, role: "EXPERT", full_name: "Priya Sharma" });
    expect(claims.exp - claims.iat).toBe(604800);
    expect(await verifyToken(t, key)).toMatchObject({ userId: user.userId, role: "EXPERT", fullName: "Priya Sharma", email: "p@x.test" });
  });

  it("rejects a token signed with another key, a wrong audience, an expired one and junk", async () => {
    expect(await verifyToken(await signToken(user, other), key)).toBeNull();
    const wrongAud = await new SignJWT({ role: "EXPERT" }).setProtectedHeader({ alg: "HS256" }).setIssuer("GCODE").setAudience("SOMEONE_ELSE").setSubject("1").setExpirationTime("1h").sign(key);
    expect(await verifyToken(wrongAud, key)).toBeNull();
    const expired = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setIssuer("GCODE").setAudience("GCODE_FRONTEND").setSubject("1").setIssuedAt(1).setExpirationTime(2).sign(key);
    expect(await verifyToken(expired, key)).toBeNull();
    expect(await verifyToken("abc.def.ghi", key)).toBeNull();
    expect(await verifyToken(undefined, key)).toBeNull();
  });
});

const fakeDb = (over: Partial<Record<"queryOne" | "execute" | "call", unknown>> = {}) =>
  ({ queryOne: vi.fn().mockResolvedValue(null), execute: vi.fn().mockResolvedValue(0), call: vi.fn().mockResolvedValue({}), ...over }) as never;
const sign = vi.fn().mockResolvedValue("tok");

describe("accounts (AUTH_PKG's rules and messages)", () => {
  it("OTP is six upper-case letters or digits", () => {
    for (let i = 0; i < 50; i++) expect(generateOtp()).toMatch(/^[A-Z0-9]{6}$/);
  });

  it("sign-in: no match is 401 'Invalid email or password'; a match is signed with the role", async () => {
    expect(await signIn(fakeDb(), sign, "a@x.test", "h")).toEqual({ ok: false, status: 401, message: "Invalid email or password" });
    const row = { user_id: "9", email: "a@x.test", full_name: "A", role_id: 1, role_name: "fresher", password_hash: "h" };
    const res = await signIn(fakeDb({ queryOne: vi.fn().mockResolvedValue(row) }), sign, "a@x.test", "h");
    expect(res).toEqual({ ok: true, data: { user_id: "9", role_name: "FRESHER", token: "tok" } });
  });

  it("sign-in: an account with no role yet is NONE", async () => {
    const row = { user_id: "9", email: "a@x.test", full_name: "A", role_id: null, role_name: null, password_hash: "h" };
    const res = await signIn(fakeDb({ queryOne: vi.fn().mockResolvedValue(row) }), sign, "a@x.test", "h");
    expect(res.ok && res.data.role_name).toBe("NONE");
  });

  it("sign-up: an account that already has a password is 409 and nothing is written or emailed", async () => {
    const db = fakeDb({ queryOne: vi.fn().mockResolvedValue({ user_id: "9", password_hash: "x" }) });
    expect(await signUp(db, { email: "a@x.test", fullName: "A", phone: null, passwordHash: "h" })).toEqual({ ok: false, status: 409, message: "Email already exists" });
    expect((db as never as { execute: ReturnType<typeof vi.fn> }).execute).not.toHaveBeenCalled();
    expect((db as never as { call: ReturnType<typeof vi.fn> }).call).not.toHaveBeenCalled();
  });

  it("sign-up: a new email parks the details and sends the code", async () => {
    const db = fakeDb();
    const res = await signUp(db, { email: "a@x.test", fullName: "A", phone: "9", passwordHash: "h" });
    expect(res).toEqual({ ok: true, data: { message: "OTP sent to email" } });
    const call = (db as never as { call: ReturnType<typeof vi.fn> }).call;
    expect(call.mock.calls[0][0]).toContain("gcode_email_api.send_otp_email");
    expect(call.mock.calls[0][1].otp).toMatch(/^[A-Z0-9]{6}$/);
  });

  it("verify-otp: a miss is 401 'Invalid or expired OTP'", async () => {
    expect(await verifyOtp(fakeDb(), "a@x.test", "ZZZZZZ")).toEqual({ ok: false, status: 401, message: "Invalid or expired OTP" });
    expect((await verifyOtp(fakeDb({ execute: vi.fn().mockResolvedValue(1) }), "a@x.test", "ABC123")).ok).toBe(true);
  });

  it("select role: unknown role is 404; no verified sign-up and no role-less account is 403", async () => {
    expect(await selectRole(fakeDb(), sign, "a@x.test", "NOPE")).toEqual({ ok: false, status: 404, message: "Role not found in database" });
    const queryOne = vi.fn().mockResolvedValueOnce({ role_id: 3 }).mockResolvedValue(null);
    expect(await selectRole(fakeDb({ queryOne }), sign, "a@x.test", "EXPERT")).toEqual({ ok: false, status: 403, message: "Email not verified or session expired" });
  });

  it("select role: an account that already has a role cannot be given another this way", async () => {
    const queryOne = vi.fn().mockResolvedValueOnce({ role_id: 3 }).mockResolvedValueOnce(null).mockResolvedValue({ user_id: "9", role_id: 2, password_hash: "h" });
    const res = await selectRole(fakeDb({ queryOne }), sign, "a@x.test", "EXPERT");
    expect(res).toMatchObject({ ok: false, status: 403 });
  });

  it("reset password: an unknown or expired token is 401 and no password changes", async () => {
    const db = fakeDb();
    expect(await resetPassword(db, "t", "h")).toEqual({ ok: false, status: 401, message: "Reset link is invalid or has expired" });
    expect((db as never as { execute: ReturnType<typeof vi.fn> }).execute).not.toHaveBeenCalled();
  });
});
