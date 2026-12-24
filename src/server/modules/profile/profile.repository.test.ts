import { beforeEach, describe, expect, it, vi } from "vitest";

// On Oracle the repository runs GCODE_PROFILE_API's blocks (runDirect); on Postgres the TypeScript port.
const driver = vi.hoisted(() => ({ postgres: false }));
const runDirect = vi.hoisted(() => vi.fn());
const pg = vi.hoisted(() => ({ me: vi.fn(), save: vi.fn(), saveFile: vi.fn(), publish: vi.fn(), account: vi.fn(), setActive: vi.fn(), skills: vi.fn() }));
vi.mock("../../db/dialect", () => ({ isPostgres: () => driver.postgres }));
vi.mock("../../db/direct", () => ({ runDirect }));
vi.mock("../../../infrastructure/database", () => ({ getDatabase: vi.fn() }));
vi.mock("./profile.postgres", () => ({ profilePostgres: pg }));

const { createProfileRepository } = await import("./profile.repository");
const { AppError } = await import("../../http/errors");

const answer = (status: number, body: unknown) => runDirect.mockResolvedValueOnce({ status, text: JSON.stringify(body) });

beforeEach(() => {
  driver.postgres = false;
  runDirect.mockReset();
});

describe("profile repository on Oracle", () => {
  it("runs the package's block as the caller, with the body as JSON", async () => {
    answer(200, { ok: true });
    await createProfileRepository().saveSection("42", "basic", { fields: { fullName: "Asha" } });
    expect(runDirect.mock.calls[0][1]).toEqual({ method: "PUT", path: "/profiles/me/basic", userId: "42", body: '{"fields":{"fullName":"Asha"}}' });
  });

  it("reads the document and keeps long ids whole", async () => {
    runDirect.mockResolvedValueOnce({ status: 200, text: '{"role":"expert","user_id":123456789012345678901234567890}' });
    expect(await createProfileRepository().document("42")).toEqual({ role: "expert", user_id: "123456789012345678901234567890" });
  });

  it("publishes with POST and unpublishes with DELETE", async () => {
    answer(200, { ok: true });
    answer(200, { ok: true });
    const repo = createProfileRepository();
    await repo.setPublished("42", true);
    await repo.setPublished("42", false);
    expect(runDirect.mock.calls.map((c) => [c[1].method, c[1].path])).toEqual([
      ["POST", "/profiles/me/publish"],
      ["DELETE", "/profiles/me/publish"],
    ]);
  });

  it("pauses with POST and resumes with DELETE, returning the account", async () => {
    answer(200, { deactivated: true });
    expect(await createProfileRepository().setActive("42", false)).toEqual({ deactivated: true });
    expect(runDirect.mock.calls[0][1]).toMatchObject({ method: "POST", path: "/profiles/account/deactivate" });
  });

  it("passes the skills term as the package's parameter", async () => {
    answer(200, ["React"]);
    expect(await createProfileRepository().searchSkills("42", "re act")).toEqual(["React"]);
    expect(runDirect.mock.calls[0][1].path).toBe("/profiles/skills?term=re%20act");
  });

  it("turns the package's refusals into AppError", async () => {
    answer(409, { error: "Finish your profile before you publish" });
    const err = await createProfileRepository()
      .setPublished("42", true)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "CONFLICT", message: "Finish your profile before you publish" });
  });

  it("never passes a database failure on", async () => {
    answer(500, { error: "Unexpected error" });
    await expect(createProfileRepository().document("42")).rejects.toMatchObject({ code: "INTERNAL" });
  });
});

describe("profile repository on Postgres", () => {
  it("uses the TypeScript port and never the PL/SQL", async () => {
    driver.postgres = true;
    pg.me.mockResolvedValueOnce({ role: "expert" });
    pg.skills.mockResolvedValueOnce(["React"]);
    const repo = createProfileRepository();
    expect(await repo.document("u-1")).toEqual({ role: "expert" });
    expect(await repo.searchSkills("u-1", "re")).toEqual(["React"]);
    await repo.setActive("u-1", true);
    expect(pg.setActive).toHaveBeenCalledWith("u-1", true);
    expect(runDirect).not.toHaveBeenCalled();
  });
});
