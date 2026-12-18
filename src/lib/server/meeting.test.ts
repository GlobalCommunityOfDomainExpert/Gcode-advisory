import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JoinInfo } from "@/lib/booking/types";

const backend = vi.fn();
vi.mock("./backend", () => ({ backend: (...a: unknown[]) => backend(...a) }));

// a developer's .env.local may hold real VideoSDK keys: the default must never reach the network from a test
vi.mock("./videosdk", async (orig) => ({ ...(await orig<typeof import("./videosdk")>()), videoSdk: () => null }));

import { previewCall, resolveCall } from "./meeting";
import type { VideoSdk } from "./videosdk";

const base: JoinInfo = {
  bookingId: 7,
  slug: "abc-defg-hij",
  role: "requester",
  state: "OPEN",
  serviceTitle: "Advice",
  otherName: "Asha",
  startAt: "2026-10-12T04:30:00Z",
  endAt: "2026-10-12T05:00:00Z",
  opensAt: "2026-10-12T04:20:00Z",
  closesAt: "2026-10-12T05:15:00Z",
  provider: "ZOHO",
  needsRoom: true,
};

const fakeSdk = () =>
    ({
      createRoom: vi.fn(async () => "room-1"),
      tokenFor: vi.fn(() => "jwt"),
      endRoom: vi.fn(async () => undefined),
      getParticipants: vi.fn(async () => []),
    }) as unknown as VideoSdk & { createRoom: ReturnType<typeof vi.fn>; tokenFor: ReturnType<typeof vi.fn> };

beforeEach(() => {
  backend.mockReset();
  process.env.MEETING_SERVER_KEY = "key-1";
});
afterEach(() => {
  delete process.env.MEETING_SERVER_KEY;
});

describe("resolveCall", () => {
  it("LOCAL gives the stand-in room link", async () => {
    expect(await resolveCall("tok", { ...base, provider: "LOCAL", room: "local-7", url: "/call/7/room" }, null)).toEqual({ kind: "link", url: "/call/7/room", external: false });
  });

  it("is unavailable when the room is not open", async () => {
    expect(await resolveCall("tok", { ...base, state: "EARLY" }, fakeSdk())).toMatchObject({ kind: "unavailable" });
  });

  it("is 'not configured' without VideoSDK or without the server key", async () => {
    expect(await resolveCall("tok", base, null)).toEqual({ kind: "unavailable", reason: "not_configured" });
    delete process.env.MEETING_SERVER_KEY;
    expect(await resolveCall("tok", base, fakeSdk())).toEqual({ kind: "unavailable", reason: "not_configured" });
  });

  it("previewCall: a video room is made on 'Join now', the stand-in room is already there, no VideoSDK means not configured", () => {
    expect(previewCall(base, fakeSdk())).toEqual({ kind: "join" });
    expect(previewCall({ ...base, provider: "LOCAL" }, fakeSdk())).toBeNull();
    expect(previewCall(base, null)).toEqual({ kind: "unavailable", reason: "not_configured" });
  });
});

describe("resolveCall with VideoSDK", () => {
  const at = (iso: string) => vi.setSystemTime(new Date(iso));

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("holds the booker back until the start, and creates nothing", async () => {
    const sdk = fakeSdk();
    at("2026-10-12T04:29:00Z");
    const out = await resolveCall("tok", base, sdk);
    expect(out).toEqual({ kind: "unavailable", reason: "early", opensAt: "2026-10-12T04:30:00.000Z" });
    expect(sdk.createRoom).not.toHaveBeenCalled();
    expect(backend).not.toHaveBeenCalled();
  });

  it("lets the booker in from the start with a token for their own id", async () => {
    const sdk = fakeSdk();
    backend.mockResolvedValueOnce({ ok: true, data: { ok: true } }).mockResolvedValueOnce({ ok: true, data: { ...base, room: "room-1" } });
    at("2026-10-12T04:30:00Z");
    const out = await resolveCall("tok", base, sdk);
    expect(out).toEqual({ kind: "room", token: "jwt", roomId: "room-1" });
    expect(sdk.tokenFor).toHaveBeenCalledWith("room-1", "requester", "7-requester", expect.any(Number));
    expect(backend.mock.calls[0][1].headers).toEqual({ "X-Server-Key": "key-1" });
  });

  it("lets the expert in five minutes early, but not earlier", async () => {
    const sdk = fakeSdk();
    const expert = { ...base, role: "expert" as const };
    at("2026-10-12T04:24:59Z");
    expect(await resolveCall("tok", expert, sdk)).toMatchObject({ kind: "unavailable", reason: "early", opensAt: "2026-10-12T04:25:00.000Z" });
    backend.mockResolvedValueOnce({ ok: true, data: { ok: true } }).mockResolvedValueOnce({ ok: true, data: { ...base, room: "room-1" } });
    at("2026-10-12T04:25:00Z");
    expect(await resolveCall("tok", expert, sdk)).toMatchObject({ kind: "room" });
  });

  it("reuses the room the database already holds", async () => {
    const sdk = fakeSdk();
    at("2026-10-12T04:40:00Z");
    const out = await resolveCall("tok", { ...base, room: "room-0" }, sdk);
    expect(out).toMatchObject({ kind: "room", roomId: "room-0" });
    expect(sdk.createRoom).not.toHaveBeenCalled();
  });
});
