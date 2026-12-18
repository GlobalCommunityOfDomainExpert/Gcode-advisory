import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Completion } from "@/lib/profile/types";

// completion is the one thing each test sets; everything else in the profile config is the real thing
const state = vi.hoisted(() => ({ pct: 50 }));
vi.mock("../../../lib/profile/config", async (real) => {
  const mod = await real<typeof import("../../../lib/profile/config")>();
  return {
    ...mod,
    completion: (): Completion => ({
      pct: state.pct,
      per: [
        { id: "basic", label: "Basic", filled: state.pct === 100 ? 2 : 1, total: 2 },
        { id: "about", label: "About", filled: state.pct === 100 ? 1 : 0, total: 1 },
      ],
    }),
  };
});
// the default repository and photo storage are never used: each test hands in its own
vi.mock("../../db/transaction", () => ({ standalone: vi.fn(), transaction: vi.fn() }));
vi.mock("../../../lib/server/photo-storage", () => ({ photoStorageOn: () => false, uploadProfilePhoto: vi.fn() }));

const { createProfileService } = await import("./profile.service");
const { AppError } = await import("../../http/errors");
type Repo = import("./profile.repository").ProfileRepository;

const expert = { userId: "u-1", role: "EXPERT", fullName: "Asha Rao" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);

function fakeRepo(doc: Record<string, unknown> = { role: "expert", fields: { fullName: "Asha Rao" }, published: false }) {
  return {
    document: vi.fn(async () => doc),
    saveSection: vi.fn(async () => {}),
    saveFile: vi.fn(async () => {}),
    setPublished: vi.fn(async () => {}),
    account: vi.fn(async () => ({ name: "Asha", email: "a@x.in", phoneLast4: null, phoneVerified: false, deactivated: false, memberSince: "2026-01-01T00:00:00Z" })),
    setActive: vi.fn(async (_: string, active: boolean) => ({
      name: "Asha", email: "a@x.in", phoneLast4: null, phoneVerified: false, deactivated: !active, memberSince: "2026-01-01T00:00:00Z",
    })),
    searchSkills: vi.fn(async (): Promise<unknown> => ["React", "Redux", 3]),
  } satisfies Repo;
}

async function refusal(p: Promise<unknown>) {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(AppError);
  const e = err as InstanceType<typeof AppError>;
  return { code: e.code, message: e.message };
}

beforeEach(() => {
  state.pct = 50;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("profile service", () => {
  it("loads the normalised profile with its completion", async () => {
    const view = await createProfileService(fakeRepo()).load(expert);
    expect(view.profile.role).toBe("expert");
    expect(view.profile.fields.fullName).toBe("Asha Rao");
    expect(view.completion.pct).toBe(50);
  });

  it("refuses someone who has not chosen a role", async () => {
    expect(await refusal(createProfileService(fakeRepo()).load({ ...expert, role: "INVESTOR" }))).toEqual({
      code: "FORBIDDEN",
      message: "Finish choosing who you are first.",
    });
  });

  it("says only 'try again' when the database fails, as before", async () => {
    const repo = fakeRepo();
    repo.document.mockRejectedValueOnce(new Error("ORA-00942: table or view does not exist"));
    expect(await refusal(createProfileService(repo).load(expert))).toEqual({ code: "UNAVAILABLE", message: "Could not load your profile." });
  });

  describe("saving a section", () => {
    it("answers 404 for a tab the role does not have", async () => {
      expect(await refusal(createProfileService(fakeRepo()).saveSection(expert, "pitch", {}))).toEqual({ code: "NOT_FOUND", message: "Unknown section." });
    });

    it("applies the tab's own rules and messages", async () => {
      const repo = fakeRepo();
      expect(await refusal(createProfileService(repo).saveSection(expert, "basic", { fullName: "" }))).toEqual({
        code: "BAD_REQUEST",
        message: "Full name can’t be empty.",
      });
      expect(repo.saveSection).not.toHaveBeenCalled();
    });

    it("saves the parsed patch and returns the re-read profile", async () => {
      const repo = fakeRepo();
      const view = await createProfileService(repo).saveSection(expert, "basic", { fullName: "Asha R", location: "Pune", extra: "ignored" });
      expect(repo.saveSection).toHaveBeenCalledWith("u-1", "basic", { fields: { fullName: "Asha R", location: "Pune" } });
      expect(view.profile.fields.fullName).toBe("Asha Rao");
    });

    it("takes a live profile down when a save drops it below 100%", async () => {
      const repo = fakeRepo({ role: "expert", fields: {}, published: true });
      const view = await createProfileService(repo).saveSection(expert, "basic", { fullName: "Asha" });
      expect(repo.setPublished).toHaveBeenCalledWith("u-1", false);
      expect(view.profile.published).toBe(false);
    });

    it("hides a refused write behind the old message", async () => {
      const repo = fakeRepo();
      repo.saveSection.mockRejectedValueOnce(new AppError("BAD_REQUEST", "Unknown domain"));
      expect(await refusal(createProfileService(repo).saveSection(expert, "basic", { fullName: "Asha" }))).toEqual({
        code: "UNAVAILABLE",
        message: "Could not save. Please try again.",
      });
    });
  });

  describe("publishing", () => {
    it("refuses below 100%, naming how many sections are left", async () => {
      const repo = fakeRepo();
      expect(await refusal(createProfileService(repo).setPublished(expert, true))).toEqual({
        code: "CONFLICT",
        message: "Finish 2 more sections before you publish.",
      });
      expect(repo.setPublished).not.toHaveBeenCalled();
    });

    it("publishes a complete profile", async () => {
      state.pct = 100;
      const repo = fakeRepo();
      await createProfileService(repo).setPublished(expert, true);
      expect(repo.setPublished).toHaveBeenCalledWith("u-1", true);
    });

    it("always lets the profile be taken down", async () => {
      const repo = fakeRepo();
      await createProfileService(repo).setPublished(expert, false);
      expect(repo.setPublished).toHaveBeenCalledWith("u-1", false);
    });
  });

  describe("uploads", () => {
    it("refuses a kind the role does not have", async () => {
      expect(await refusal(createProfileService(fakeRepo()).uploadFile(expert, "deck", PDF, "deck.pdf"))).toEqual({
        code: "NOT_FOUND",
        message: "That upload isn’t part of your profile.",
      });
    });

    it("goes by the bytes, not the name", async () => {
      expect(await refusal(createProfileService(fakeRepo()).uploadFile(expert, "photo", PDF, "me.png"))).toEqual({
        code: "BAD_REQUEST",
        message: "Choose a JPG or PNG up to 5 MB.",
      });
    });

    it("stores the bytes as base64 under a safe name", async () => {
      const repo = fakeRepo();
      await createProfileService(repo, { on: () => false, upload: vi.fn() }).uploadFile(expert, "photo", PNG, "My photo (1).PNG");
      expect(repo.saveFile).toHaveBeenCalledWith("u-1", "photo", { name: "My-photo-1.png", contentType: "image/png", data: Buffer.from(PNG).toString("base64") });
    });

    it("keeps only the address when photo storage is on", async () => {
      const repo = fakeRepo();
      const upload = vi.fn(async () => "https://bucket/photos/a.png");
      await createProfileService(repo, { on: () => true, upload }).uploadFile(expert, "photo", PNG, "me.png");
      expect(upload).toHaveBeenCalledWith(PNG, "png", "image/png");
      expect(repo.saveFile).toHaveBeenCalledWith("u-1", "photo", { name: "me.png", contentType: "image/png", url: "https://bucket/photos/a.png" });
    });
  });

  describe("skills type-ahead", () => {
    it("skips the lookup for an empty term", async () => {
      const repo = fakeRepo();
      expect(await createProfileService(repo).searchSkills(expert, "")).toEqual({ skills: [] });
      expect(repo.searchSkills).not.toHaveBeenCalled();
    });

    it("keeps only text", async () => {
      expect(await createProfileService(fakeRepo()).searchSkills(expert, "re")).toEqual({ skills: ["React", "Redux"] });
    });

    it("answers an empty list when the lookup fails", async () => {
      const repo = fakeRepo();
      repo.searchSkills.mockRejectedValueOnce(new Error("down"));
      expect(await createProfileService(repo).searchSkills(expert, "re")).toEqual({ skills: [] });
    });
  });

  it("pauses and resumes the account", async () => {
    const repo = fakeRepo();
    expect(await createProfileService(repo).setDeactivated(expert, true)).toEqual({ deactivated: true });
    expect(repo.setActive).toHaveBeenLastCalledWith("u-1", false);
    expect(await createProfileService(repo).setDeactivated(expert, false)).toEqual({ deactivated: false });
  });
});
