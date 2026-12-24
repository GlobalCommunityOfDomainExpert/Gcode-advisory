import { describe, expect, it, vi } from "vitest";
import { bindNames, findRoute, hasDirectRoute, mapError, runDirect } from "./direct";
import { DB_ROUTES } from "./routes";

describe("bindNames", () => {
  it("skips colons inside string literals", () => {
    expect(bindNames(`v_out := '{"ok":true}'; x(:id, :body_text, :id);`)).toEqual(["id", "body_text"]);
  });
  it("does not read := as a bind", () => {
    expect(bindNames("v_out := f(:a); :status_code := 201;")).toEqual(["a", "status_code"]);
  });
});

describe("routing", () => {
  it("prefers a literal segment over a parameter", () => {
    expect(findRoute("GET", "/bookings/me")?.c.route.path).toBe("/bookings/me");
    expect(findRoute("GET", "/bookings/123")?.params).toEqual({ id: "123" });
  });
  it("matches the nested and the bare paths", () => {
    expect(findRoute("POST", "/bookings/9/reschedule/accept")?.params).toEqual({ id: "9" });
    expect(findRoute("POST", "/bookings")?.c.route.path).toBe("/bookings");
    expect(findRoute("PUT", "/profiles/me/skills")?.params).toEqual({ section: "skills" });
  });
  it("has no block for AUTH_PKG calls", () => {
    expect(hasDirectRoute("POST", "/auth/sign-in")).toBe(false);
    expect(hasDirectRoute("GET", "/directory/guest?term=a")).toBe(true);
  });
  it("has no duplicate method+path", () => {
    const keys = DB_ROUTES.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("mapError (the handlers' SQLCODE block)", () => {
  it("maps the standard codes", () => {
    expect(mapError("std", 20101, "ORA-20101: Not found\nORA-06512: at line 4")).toEqual({ status: 404, message: "Not found" });
    expect(mapError("std", 20105, "ORA-20105: Not yours")).toEqual({ status: 403, message: "Not yours" });
    expect(mapError("std", 20104, "ORA-20104: Taken")).toEqual({ status: 409, message: "Taken" });
    expect(mapError("std", 40441, "ORA-40441: JSON syntax error")).toEqual({ status: 400, message: "The request body is not valid JSON" });
    expect(mapError("std", 1, "ORA-00001: unique constraint (X.Y) violated")).toEqual({ status: 500, message: "Unexpected error" });
  });
  it("maps the profile and guest styles", () => {
    expect(mapError("profile", 20002, "ORA-20002: No profile")).toEqual({ status: 404, message: "No profile" });
    expect(mapError("profile", 20101, "ORA-20101: x").status).toBe(500);
    expect(mapError("guest", 20101, "ORA-20101: x")).toEqual({ status: 404, message: "Expert not found" });
    expect(mapError("guest", 6502, "ORA-06502").status).toBe(500);
  });
});

describe("runDirect", () => {
  const db = (call: ReturnType<typeof vi.fn>) => async () => ({ call }) as never;

  it("binds path, query, body and the verified user, and returns the package JSON", async () => {
    const call = vi.fn().mockResolvedValue({ p_out: '{"ok":true}' });
    const res = await runDirect(db(call), { method: "POST", path: "/bookings/77/cancel", body: '{"reason":"r"}', userId: "42" });
    expect(res).toEqual({ status: 200, text: '{"ok":true}' });
    const [sql, binds] = call.mock.calls[0];
    // the token was checked in Next: no AUTH_PKG call, only "does this user exist"
    expect(sql).toContain("v_uid := TO_NUMBER(:p_uid)");
    expect(sql).not.toContain("resolve_user");
    expect(binds).toMatchObject({ id: "77", body_text: '{"reason":"r"}', p_uid: "42", p_out: { out: "clob" } });
    expect(binds).not.toHaveProperty("p_authorization");
  });

  it("answers 401 for a user route with no verified user, without touching the database", async () => {
    const call = vi.fn();
    expect(await runDirect(db(call), { method: "GET", path: "/notifications/me" })).toEqual({ status: 401, text: '{"error":"Unauthorized"}' });
    expect(await runDirect(db(call), { method: "GET", path: "/notifications/me", userId: "1 OR 1=1" })).toEqual({ status: 401, text: '{"error":"Unauthorized"}' });
    expect(call).not.toHaveBeenCalled();
  });

  it("needs no user for guest routes", async () => {
    const call = vi.fn().mockResolvedValue({ p_out: "[]" });
    expect((await runDirect(db(call), { method: "GET", path: "/directory/guest?term=a" }))?.status).toBe(200);
    expect(call.mock.calls[0][1]).not.toHaveProperty("p_uid");
  });

  it("passes the server key only to server routes", async () => {
    const call = vi.fn().mockResolvedValue({ p_out: '{"ok":true}' });
    await runDirect(db(call), { method: "GET", path: "/bookings/pending-attendance", serverKey: "k" });
    expect(call.mock.calls[0][1]).toMatchObject({ p_server_key: "k" });
    expect(call.mock.calls[0][0]).not.toContain("resolve_user");
  });

  it("reads the status the handler set", async () => {
    const call = vi.fn().mockResolvedValue({ p_out: "{}", status_code: 201 });
    expect((await runDirect(db(call), { method: "POST", path: "/bookings", body: "{}", userId: "7" }))?.status).toBe(201);
  });

  it("turns an ORA error into the handler's status and message", async () => {
    const err = Object.assign(new Error("ORA-20101: Booking not found\nORA-06512: at line 9"), { cause: { errorNum: 20101 } });
    const call = vi.fn().mockRejectedValue(err);
    expect(await runDirect(db(call), { method: "GET", path: "/bookings/5", userId: "7" })).toEqual({ status: 404, text: '{"error":"Booking not found"}' });
  });

  it("returns null for a path that is not ported", async () => {
    expect(await runDirect(db(vi.fn()), { method: "POST", path: "/auth/sign-in", body: "{}" })).toBeNull();
  });
});
