import { beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.fn();
const getSession = vi.fn();
const postgres = { on: false };
const transaction = vi.fn();
const join = vi.fn();
vi.mock("../../../lib/server/backend", () => ({ backend: (...a: unknown[]) => backend(...a) }));
vi.mock("../../../lib/server/session", () => ({ getSession: () => getSession() }));
vi.mock("../../db/dialect", () => ({ isPostgres: () => postgres.on }));
vi.mock("../../db/transaction", () => ({ transaction: (work: (tx: unknown) => unknown) => transaction(work) }));
vi.mock("../../auth/user-exists", () => ({ userExists: async (id: string) => id === "u-1" }));
vi.mock("../booking/session", () => ({ join: (...a: unknown[]) => join(...a) }));

import { createMeetingRepository, toMeetingError } from "./meeting.repository";
import { ServiceError } from "../../http/service-error";

const repo = createMeetingRepository();

beforeEach(() => {
  backend.mockReset();
  getSession.mockReset();
  transaction.mockReset();
  join.mockReset();
  postgres.on = false;
});

describe("toMeetingError", () => {
  it("keeps the old routes' statuses and wording", () => {
    expect(toMeetingError(401, "Unauthorized")).toMatchObject({ code: "UNAUTHENTICATED", message: "Please sign in again." });
    expect(toMeetingError(404, "HTTP 404")).toMatchObject({ code: "NOT_FOUND", message: "We couldn’t find that." });
    expect(toMeetingError(409, "This session is not confirmed")).toMatchObject({ code: "CONFLICT", status: 409, message: "This session is not confirmed" });
    expect(toMeetingError(403, "No")).toMatchObject({ code: "FORBIDDEN" });
    expect(toMeetingError(400, "Bad")).toMatchObject({ code: "BAD_REQUEST" });
    expect(toMeetingError(502, "backend unreachable")).toMatchObject({ code: "UNAVAILABLE", message: "Something went wrong. Please try again." });
  });
});

describe("on Oracle (PL/SQL through backend())", () => {
  it("calls the old path with this request's session token", async () => {
    getSession.mockResolvedValue({ userId: "u-1", token: "tok" });
    backend.mockResolvedValue({ ok: true, data: { endAt: "x", extendedMin: 0, canExtend: false } });
    expect(await repo.clock("abc-defg-hij", "u-1")).toEqual({ endAt: "x", extendedMin: 0, canExtend: false });
    expect(backend).toHaveBeenCalledWith("/bookings/call/abc-defg-hij/clock", { token: "tok" });
  });

  it("refuses when the cookie is not the user's", async () => {
    getSession.mockResolvedValue({ userId: "u-2", token: "tok" });
    await expect(repo.join("abc-defg-hij", "u-1")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(backend).not.toHaveBeenCalled();
  });

  it("turns the database's refusal into an AppError", async () => {
    getSession.mockResolvedValue({ userId: "u-1", token: "tok" });
    backend.mockResolvedValue({ ok: false, status: 409, message: "This session is not confirmed" });
    await expect(repo.join("abc-defg-hij", "u-1")).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("reports the room with the server key", async () => {
    backend.mockResolvedValue({ ok: true, data: { ok: true } });
    await repo.setRoom(7, "room-1", "key-1");
    expect(backend).toHaveBeenCalledWith("/bookings/7/room", {
      body: { provider: "ZOHO", room: "room-1", url: "https://videosdk.invalid/" },
      headers: { "X-Server-Key": "key-1" },
    });
  });
});

describe("on Postgres (the TypeScript port)", () => {
  beforeEach(() => {
    postgres.on = true;
    transaction.mockImplementation((work: (tx: unknown) => unknown) => work("tx"));
  });

  it("runs the port in a transaction, without backend()", async () => {
    join.mockResolvedValue({ bookingId: 7 });
    expect(await repo.join("abc-defg-hij", "u-1")).toEqual({ bookingId: 7 });
    expect(join).toHaveBeenCalledWith("tx", "abc-defg-hij", "u-1");
    expect(backend).not.toHaveBeenCalled();
  });

  it("a user who no longer exists is signed out", async () => {
    await expect(repo.join("abc-defg-hij", "gone")).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("a business-rule refusal becomes an AppError", async () => {
    join.mockRejectedValue(new ServiceError(404, "Not found"));
    await expect(repo.join("abc-defg-hij", "u-1")).rejects.toMatchObject({ code: "NOT_FOUND", message: "Not found" });
  });
});
