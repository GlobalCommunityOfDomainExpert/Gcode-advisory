import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/server/http/errors";
import { ServiceError } from "@/server/http/service-error";

// runAsUser: the TypeScript port in a transaction on Postgres, the PL/SQL route on Oracle, both answering in backend()'s shape.

const db = vi.hoisted(() => ({
  postgres: true,
  userExists: true,
  direct: vi.fn(),
  tx: { marker: "tx" },
}));

vi.mock("@/server/db/dialect", () => ({ isPostgres: () => db.postgres }));
vi.mock("@/server/auth/user-exists", () => ({ userExists: async () => db.userExists }));
vi.mock("@/server/db/transaction", () => ({ transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db.tx) }));
vi.mock("@/server/db/direct", () => ({ runDirect: (...a: unknown[]) => db.direct(...a) }));
vi.mock("@/infrastructure/database", () => ({ getDatabase: async () => ({}) }));

import { runAsUser, toAppError, unwrap } from "./booking.repository";

const USER = "11111111-2222-3333-4444-555555555555";
const plsql = { method: "POST" as const, path: "/bookings/42/accept", body: { reason: "BUSY", note: "" } };

beforeEach(() => {
  db.postgres = true;
  db.userExists = true;
  db.direct.mockReset();
});

describe("runAsUser on Postgres", () => {
  it("runs the TypeScript port in a transaction and answers with its JSON", async () => {
    const pg = vi.fn(async (tx: unknown) => ({ id: 42, tx, at: new Date("2026-10-20T04:30:00Z"), gone: undefined }));
    expect(await runAsUser(USER, pg, plsql)).toEqual({ ok: true, data: { id: 42, tx: db.tx, at: "2026-10-20T04:30:00.000Z" } });
    expect(db.direct).not.toHaveBeenCalled();
  });

  it("passes a business-rule refusal through with its status and words", async () => {
    const pg = async () => {
      throw new ServiceError(409, "That time is no longer available");
    };
    expect(await runAsUser(USER, pg, plsql)).toEqual({ ok: false, status: 409, message: "That time is no longer available" });
  });

  it("answers 401 for a user who no longer exists, without running anything", async () => {
    db.userExists = false;
    const pg = vi.fn();
    expect(await runAsUser(USER, pg, plsql)).toMatchObject({ ok: false, status: 401 });
    expect(pg).not.toHaveBeenCalled();
  });

  it("hides an unexpected error behind a 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const pg = async () => {
      throw new Error("relation gcode_bookings does not exist");
    };
    expect(await runAsUser(USER, pg, plsql)).toEqual({ ok: false, status: 500, message: "Unexpected error" });
  });
});

describe("runAsUser on Oracle", () => {
  beforeEach(() => {
    db.postgres = false;
  });

  it("runs the PL/SQL route for the same method, path and body, as the user", async () => {
    db.direct.mockResolvedValue({ status: 200, text: '{"id":42,"user_id":123456789012345678901234567890}' });
    const pg = vi.fn();
    const out = await runAsUser(USER, pg, { ...plsql, serverKey: "k" });
    expect(out).toEqual({ ok: true, data: { id: 42, user_id: "123456789012345678901234567890" } });
    expect(pg).not.toHaveBeenCalled();
    expect(db.direct.mock.calls[0][1]).toEqual({ method: "POST", path: "/bookings/42/accept", body: '{"reason":"BUSY","note":""}', userId: USER, serverKey: "k" });
  });

  it("maps the package's error envelope and ORA- messages to { ok: false }", async () => {
    db.direct.mockResolvedValue({ status: 409, text: '{"error":"ORA-20409: That time is no longer available"}' });
    expect(await runAsUser(USER, vi.fn(), plsql)).toEqual({ ok: false, status: 409, message: "That time is no longer available" });
    db.direct.mockResolvedValue({ status: 404, text: "" });
    expect(await runAsUser(USER, vi.fn(), plsql)).toEqual({ ok: false, status: 404, message: "HTTP 404" });
  });

  it("answers 502 when the database cannot be reached", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.direct.mockRejectedValue(Object.assign(new Error("ORA-12541"), { code: "CONNECTION_FAILED" }));
    expect(await runAsUser(USER, vi.fn(), plsql)).toEqual({ ok: false, status: 502, message: "backend unreachable" });
  });
});

describe("toAppError", () => {
  const err = (status: number, message = "Words for people") => toAppError({ ok: false, status, message });

  it("passes 400, 403, 404 and 409 through with their message, as relayError did", () => {
    expect(err(400)).toMatchObject({ code: "BAD_REQUEST", message: "Words for people" });
    expect(err(403)).toMatchObject({ code: "FORBIDDEN" });
    expect(err(404)).toMatchObject({ code: "NOT_FOUND" });
    expect(err(409)).toMatchObject({ code: "CONFLICT" });
    expect(err(404, "HTTP 404")).toMatchObject({ code: "NOT_FOUND", message: "We couldn’t find that." });
  });

  it("asks to sign in again on 401 and keeps everything else out of the response", () => {
    expect(err(401)).toMatchObject({ code: "UNAUTHENTICATED", message: "Please sign in again." });
    const outage = err(502, "backend unreachable");
    expect(outage).not.toBeInstanceOf(AppError);
  });

  it("unwrap returns the data or throws", () => {
    expect(unwrap({ ok: true, data: 1 })).toBe(1);
    expect(() => unwrap({ ok: false, status: 409, message: "Taken" })).toThrow("Taken");
  });
});
