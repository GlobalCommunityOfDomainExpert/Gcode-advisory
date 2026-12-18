import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { z } from "zod";
import { AppError } from "@/server/http/errors";
import { created } from "@/server/http/responses";

// route() is Gcode-Events' wrapper (the shared http package); these check it is wired to Advisory's session.

const session = vi.hoisted(() => ({ user: null as null | { userId: string; role: string; fullName: string } }));

vi.mock("@globalcommunityofdomainexpert/session", () => ({
  getSessionUser: async () => session.user,
  isAdmin: (u: { role: string } | null) => u?.role === "ADMIN",
}));

import { route } from "./handler";

const ctx = (params: Record<string, string> = {}) => ({ params: Promise.resolve(params) });
const req = (method: string, body?: unknown) =>
  new NextRequest("https://uat.gcode.in/advisory/api/v1/things", {
    method,
    ...(body !== undefined && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  });

beforeEach(() => {
  session.user = null;
});

describe("route()", () => {
  const echo = route({ body: z.object({ name: z.string().min(1) }) }, async ({ body, user }) => ({ name: body.name, by: user.userId }));
  const signIn = (role = "EXPERT") => (session.user = { userId: "u-1", role, fullName: "Asha" });

  it("wraps a plain result in { data }, with identity from the session", async () => {
    signIn();
    const res = await echo(req("POST", { name: "x" }), ctx());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { name: "x", by: "u-1" } });
  });

  it("lets a handler choose its status", async () => {
    signIn();
    const res = await route({}, async () => created({ id: "1" }))(req("POST"), ctx());
    expect(res.status).toBe(201);
  });

  it("401 without a session, 403 on admin routes", async () => {
    expect((await echo(req("POST", { name: "x" }), ctx())).status).toBe(401);
    signIn();
    expect((await route({ auth: "admin" }, async () => "ok")(req("GET"), ctx())).status).toBe(403);
  });

  it("400 VALIDATION with zod details, AppError codes passed through", async () => {
    signIn();
    const bad = await echo(req("POST", { name: "" }), ctx());
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe("VALIDATION");
    const clash = await route({}, async () => {
      throw new AppError("CONFLICT", "Already applied");
    })(req("POST"), ctx());
    expect(await clash.json()).toEqual({ error: { code: "CONFLICT", message: "Already applied" } });
  });
});
