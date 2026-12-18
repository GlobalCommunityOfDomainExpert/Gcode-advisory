import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ postgres: true }));
vi.mock("../db/dialect", () => ({ isPostgres: () => db.postgres }));
vi.mock("../db/transaction", () => ({ transaction: vi.fn(async () => ({ ok: true })) }));
vi.mock("../auth/user-exists", () => ({ userExists: async (id: string) => id === "7" }));

const { runPorted } = await import("./ported");
const { transaction } = await import("../db/transaction");
const { ServiceError } = await import("./service-error");

describe("runPorted", () => {
  it("leaves unported calls to the PL/SQL handlers", async () => {
    expect(await runPorted("GET", "/profiles/me", "7")).toBeNull();
    expect(await runPorted("POST", "/bookings/reviews", "7")).toBeNull();
  });

  it("is Postgres only", async () => {
    db.postgres = false;
    expect(await runPorted("GET", "/bookings/reviews", "7")).toBeNull();
    db.postgres = true;
  });

  it("asks for a sign-in", async () => {
    expect((await runPorted("GET", "/bookings/reviews", undefined))?.status).toBe(401);
    expect((await runPorted("GET", "/bookings/reviews/", "8"))?.status).toBe(401);
  });

  it("answers a refusal with its status", async () => {
    vi.mocked(transaction).mockRejectedValueOnce(new ServiceError(404, "Booking not found"));
    expect(await runPorted("GET", "/bookings/reviews", "7")).toEqual({ status: 404, text: '{"error":"Booking not found"}' });
  });

  it("never passes database detail on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(transaction).mockRejectedValueOnce(new Error("ORA-00942: table or view does not exist"));
    expect(await runPorted("GET", "/bookings/reviews", "7")).toEqual({ status: 500, text: '{"error":"Unexpected error"}' });
  });
});
