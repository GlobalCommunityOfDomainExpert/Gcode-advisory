import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The /api/v1/profile and /api/v1/account route files: session in, envelope out, the service doing the work.

const session = vi.hoisted(() => ({ user: null as null | { userId: string; role: string; fullName: string } }));
const service = vi.hoisted(() => ({
  load: vi.fn(),
  saveSection: vi.fn(),
  setPublished: vi.fn(),
  uploadFile: vi.fn(),
  searchSkills: vi.fn(),
  setDeactivated: vi.fn(),
}));
const limits = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("@globalcommunityofdomainexpert/session", () => ({ getSessionUser: async () => session.user, isAdmin: () => false }));
vi.mock("@/server/rate-limit/rate-limit", () => ({
  enforceRateLimits: limits,
  perIp: (name: string, limit: number, windowSec: number) => ({ name: `${name}:ip`, limit, windowSec, key: () => "ip" }),
}));
vi.mock("@/server/modules/profile/profile.service", () => ({ profileService: service }));

const profile = await import("@/app/api/v1/profile/route");
const section = await import("@/app/api/v1/profile/[section]/route");
const publish = await import("@/app/api/v1/profile/publish/route");
const files = await import("@/app/api/v1/profile/files/[kind]/route");
const skills = await import("@/app/api/v1/profile/skills/route");
const deactivate = await import("@/app/api/v1/account/deactivate/route");

const BASE = "https://uat.gcode.in/advisory/api/v1";
const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });
const view = { profile: { role: "expert" }, completion: { pct: 50, per: [] } };
const asha = { userId: "u-1", role: "EXPERT", fullName: "Asha" };

beforeEach(() => {
  session.user = asha;
  Object.values(service).forEach((f) => f.mockReset());
  limits.mockClear();
});

describe("/api/v1/profile", () => {
  it("asks for a sign-in", async () => {
    session.user = null;
    const res = await profile.GET(new NextRequest(`${BASE}/profile`), ctx());
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
  });

  it("returns the profile in the envelope", async () => {
    service.load.mockResolvedValueOnce(view);
    const res = await profile.GET(new NextRequest(`${BASE}/profile`), ctx());
    expect(await res.json()).toEqual({ data: view });
    expect(service.load).toHaveBeenCalledWith(asha);
  });

  it("saves a section with the session's identity, rate limited", async () => {
    service.saveSection.mockResolvedValueOnce(view);
    const req = new NextRequest(`${BASE}/profile/basic`, {
      method: "PUT",
      body: JSON.stringify({ fullName: "Asha" }),
      headers: { "content-type": "application/json" },
    });
    const res = await section.PUT(req, ctx({ section: "basic" }));
    expect(res.status).toBe(200);
    expect(service.saveSection).toHaveBeenCalledWith(asha, "basic", { fullName: "Asha" });
    expect(limits.mock.calls[0]).toBeDefined();
  });

  it("refuses a body that is not a JSON object", async () => {
    const req = new NextRequest(`${BASE}/profile/basic`, { method: "PUT", body: "[1]", headers: { "content-type": "application/json" } });
    const res = await section.PUT(req, ctx({ section: "basic" }));
    expect(res.status).toBe(400);
    expect(service.saveSection).not.toHaveBeenCalled();
  });

  it("publishes and unpublishes", async () => {
    service.setPublished.mockResolvedValue(view);
    await publish.POST(new NextRequest(`${BASE}/profile/publish`, { method: "POST" }), ctx());
    await publish.DELETE(new NextRequest(`${BASE}/profile/publish`, { method: "DELETE" }), ctx());
    expect(service.setPublished.mock.calls).toEqual([
      [asha, true],
      [asha, false],
    ]);
  });

  it("hands the raw upload bytes and file name to the service", async () => {
    service.uploadFile.mockResolvedValueOnce(view);
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const req = new NextRequest(`${BASE}/profile/files/photo?name=me.png`, { method: "POST", body: bytes, headers: { "content-type": "image/png" } });
    const res = await files.POST(req, ctx({ kind: "photo" }));
    expect(res.status).toBe(200);
    const [user, kind, sent, name] = service.uploadFile.mock.calls[0];
    expect([user, kind, Array.from(sent as Uint8Array), name]).toEqual([asha, "photo", Array.from(bytes), "me.png"]);
  });

  it("cleans the skills term", async () => {
    service.searchSkills.mockResolvedValueOnce({ skills: ["React"] });
    const res = await skills.GET(new NextRequest(`${BASE}/profile/skills?q=%20re%07act%20`), ctx());
    expect(await res.json()).toEqual({ data: { skills: ["React"] } });
    expect(service.searchSkills).toHaveBeenCalledWith(asha, "react");
  });
});

describe("/api/v1/account/deactivate", () => {
  it("pauses with POST and resumes with DELETE", async () => {
    service.setDeactivated.mockResolvedValueOnce({ deactivated: true }).mockResolvedValueOnce({ deactivated: false });
    const paused = await deactivate.POST(new NextRequest(`${BASE}/account/deactivate`, { method: "POST" }), ctx());
    expect(await paused.json()).toEqual({ data: { deactivated: true } });
    const resumed = await deactivate.DELETE(new NextRequest(`${BASE}/account/deactivate`, { method: "DELETE" }), ctx());
    expect(await resumed.json()).toEqual({ data: { deactivated: false } });
    expect(service.setDeactivated.mock.calls).toEqual([
      [asha, true],
      [asha, false],
    ]);
  });
});
