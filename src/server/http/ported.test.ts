import { describe, expect, it, vi } from "vitest";

const directory = vi.hoisted(() => ({ expert: vi.fn(), guestProfile: vi.fn(), search: vi.fn() }));
vi.mock("../modules/directory/directory.service", () => ({ directoryService: directory }));
vi.mock("../modules/slots/slots.service", () => ({ slotsService: { slots: vi.fn() } }));
vi.mock("../auth/user-exists", () => ({ userExists: async (id: string) => id === "7" }));

const { runPorted } = await import("./ported");
const { ServiceError } = await import("./service-error");

describe("runPorted", () => {
  it("leaves unported calls to the PL/SQL handlers", async () => {
    expect(await runPorted("GET", "/profiles/me", "7")).toBeNull();
    expect(await runPorted("POST", "/directory/experts", "7")).toBeNull();
  });

  it("ignores a trailing slash", async () => {
    expect((await runPorted("GET", "/directory/experts/", undefined))?.status).toBe(401);
  });

  it("asks for a sign-in", async () => {
    expect((await runPorted("GET", "/directory/experts", undefined))?.status).toBe(401);
    expect((await runPorted("GET", "/directory/experts", "8"))?.status).toBe(401);
  });

  it("answers a refusal with its status", async () => {
    directory.expert.mockRejectedValueOnce(new ServiceError(404, "Expert not found"));
    expect(await runPorted("GET", "/directory/experts/12", "7")).toEqual({ status: 404, text: '{"error":"Expert not found"}' });
  });

  it("never passes database detail on", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    directory.guestProfile.mockRejectedValueOnce(new Error("ORA-00942: table or view does not exist"));
    expect(await runPorted("GET", "/directory/guest/0123456789abcdef", undefined)).toEqual({ status: 500, text: '{"error":"Unexpected error"}' });
  });

  it("rejects a malformed date", async () => {
    expect((await runPorted("GET", "/services/3/slots?on_day=2026-02-30", "7"))?.status).toBe(400);
  });
});
