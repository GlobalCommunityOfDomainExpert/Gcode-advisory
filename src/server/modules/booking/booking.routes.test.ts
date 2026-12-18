import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { AppError } from "@/server/http/errors";

// The /api/v1 booking and payment routes: the old routes' guards (a profile role, same-origin writes) and the envelope.

const state = vi.hoisted(() => ({
  user: null as null | { userId: string; role: string; fullName: string },
  act: vi.fn(),
  start: vi.fn(),
}));

vi.mock("@globalcommunityofdomainexpert/session", () => ({
  getSessionUser: async () => state.user,
  isAdmin: () => false,
}));
vi.mock("@/server/rate-limit/rate-limit", () => ({
  perIp: (name: string, limit: number, windowSec: number) => ({ name, limit, windowSec, key: () => null }),
  enforceRateLimits: async () => {},
}));
vi.mock("@/server/modules/booking/booking.service", () => ({ bookingService: { act: (...a: unknown[]) => state.act(...a) } }));
vi.mock("@/server/modules/payments/payments.service", () => ({ paymentsService: { start: (...a: unknown[]) => state.start(...a) } }));

import { POST as act } from "@/app/api/v1/booking/[id]/[action]/route";
import { POST as pay } from "@/app/api/v1/booking/[id]/pay/route";

const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
const post = (body: unknown, origin: string | null = "https://uat.gcode.in") =>
  new NextRequest("https://uat.gcode.in/advisory/api/v1/booking/42/decline", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...(origin ? { origin } : {}) },
  });

beforeEach(() => {
  state.user = { userId: "u-1", role: "EXPERT", fullName: "Asha" };
  state.act.mockReset();
  state.start.mockReset();
});

describe("/api/v1/booking/:id/:action", () => {
  it("acts as the session's user and answers { data }", async () => {
    state.act.mockResolvedValue({ id: 42, status: "DECLINED" });
    const res = await act(post({ reason: "EXPERT_BUSY", note: " sorry " }), ctx({ id: "42", action: "decline" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { id: 42, status: "DECLINED" } });
    expect(state.act).toHaveBeenCalledWith("u-1", "42", "decline", { reason: "EXPERT_BUSY", note: "sorry" });
  });

  it("passes the booking backend's refusal through as its code", async () => {
    state.act.mockRejectedValue(new AppError("CONFLICT", "This request was already answered"));
    const res = await act(post({}), ctx({ id: "42", action: "accept" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code: "CONFLICT", message: "This request was already answered" } });
  });

  it("refuses an unknown action, a cross-site write and a user with no profile role", async () => {
    expect((await act(post({}), ctx({ id: "42", action: "pay" }))).status).toBe(400);
    expect((await act(post({}, "https://evil.example"), ctx({ id: "42", action: "accept" }))).status).toBe(403);
    state.user = { userId: "u-1", role: "NOBODY", fullName: "Asha" };
    const res = await act(post({}), ctx({ id: "42", action: "accept" }));
    expect(res.status).toBe(403);
    expect((await res.json()).error.message).toBe("Finish choosing who you are first.");
    expect(state.act).not.toHaveBeenCalled();
  });

  it("asks to sign in without a session", async () => {
    state.user = null;
    expect((await act(post({}), ctx({ id: "42", action: "accept" }))).status).toBe(401);
  });
});

describe("/api/v1/booking/:id/pay", () => {
  it("starts the payment for the session's user, same-origin only", async () => {
    state.start.mockResolvedValue({ orderId: "GCB42N1", gateway: "CASHFREE" });
    const ok = await pay(post({}), ctx({ id: "42" }));
    expect(await ok.json()).toEqual({ data: { orderId: "GCB42N1", gateway: "CASHFREE" } });
    expect(state.start).toHaveBeenCalledWith("u-1", "42");
    expect((await pay(post({}, null), ctx({ id: "42" }))).status).toBe(403);
    expect(state.start).toHaveBeenCalledTimes(1);
  });
});
