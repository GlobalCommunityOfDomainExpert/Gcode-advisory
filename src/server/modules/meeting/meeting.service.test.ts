import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JoinInfo } from "./meeting.schemas";
import type { MeetingRepository } from "./meeting.repository";
import type { SessionUser } from "../../auth/session";

// The repository is replaced by a fake in each test; this keeps the real one (and the database) out of the import graph.
vi.mock("./meeting.repository", () => ({ createMeetingRepository: () => ({}) }));

// a developer's .env.local may hold real VideoSDK keys: the default must never reach the network from a test
vi.mock("../../../lib/server/videosdk", async (orig) => ({ ...(await orig<typeof import("../../../lib/server/videosdk")>()), videoSdk: () => null }));

import { createMeetingService, previewCall } from "./meeting.service";
import { AppError } from "../../http/errors";
import type { VideoSdk } from "../../../lib/server/videosdk";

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

const user: SessionUser = { userId: "u-1", role: "EXPERT", fullName: "Asha" };

const fakeSdk = () =>
  ({
    createRoom: vi.fn(async () => "room-1"),
    tokenFor: vi.fn(() => "jwt"),
    endRoom: vi.fn(async () => undefined),
    getParticipants: vi.fn(async () => []),
  }) as unknown as VideoSdk & { createRoom: ReturnType<typeof vi.fn>; tokenFor: ReturnType<typeof vi.fn> };

const fakeRepo = () => {
  const repo = {
    join: vi.fn(async (): Promise<JoinInfo> => ({ ...base, room: "room-1" })),
    clock: vi.fn(async () => ({ endAt: base.endAt, extendedMin: 0, canExtend: false })),
    setRoom: vi.fn(async () => undefined),
    reportAttendance: vi.fn(async () => undefined),
    pendingAttendance: vi.fn(async () => []),
  };
  return repo as typeof repo & MeetingRepository;
};

let repo: ReturnType<typeof fakeRepo>;
let service: ReturnType<typeof createMeetingService>;

beforeEach(() => {
  repo = fakeRepo();
  service = createMeetingService(repo);
  process.env.MEETING_SERVER_KEY = "key-1";
});
afterEach(() => {
  delete process.env.MEETING_SERVER_KEY;
});

describe("resolveCall", () => {
  it("LOCAL gives the stand-in room link", async () => {
    expect(await service.resolveCall("u-1", { ...base, provider: "LOCAL", room: "local-7", url: "/call/7/room" }, null)).toEqual({ kind: "link", url: "/call/7/room", external: false });
  });

  it("is unavailable when the room is not open", async () => {
    expect(await service.resolveCall("u-1", { ...base, state: "EARLY" }, fakeSdk())).toMatchObject({ kind: "unavailable" });
  });

  it("is 'not configured' without VideoSDK or without the server key", async () => {
    expect(await service.resolveCall("u-1", base, null)).toEqual({ kind: "unavailable", reason: "not_configured" });
    delete process.env.MEETING_SERVER_KEY;
    expect(await service.resolveCall("u-1", base, fakeSdk())).toEqual({ kind: "unavailable", reason: "not_configured" });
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
    const out = await service.resolveCall("u-1", base, sdk);
    expect(out).toEqual({ kind: "unavailable", reason: "early", opensAt: "2026-10-12T04:30:00.000Z" });
    expect(sdk.createRoom).not.toHaveBeenCalled();
    expect(repo.setRoom).not.toHaveBeenCalled();
  });

  it("lets the booker in from the start with a token for their own id", async () => {
    const sdk = fakeSdk();
    at("2026-10-12T04:30:00Z");
    const out = await service.resolveCall("u-1", base, sdk);
    expect(out).toEqual({ kind: "room", token: "jwt", roomId: "room-1" });
    expect(sdk.tokenFor).toHaveBeenCalledWith("room-1", "requester", "7-requester", expect.any(Number));
    expect(repo.setRoom).toHaveBeenCalledWith(7, "room-1", "key-1");
    expect(repo.join).toHaveBeenCalledWith("abc-defg-hij", "u-1");
  });

  it("takes the room the database kept when two people arrive together", async () => {
    const sdk = fakeSdk();
    repo.join.mockResolvedValueOnce({ ...base, room: "room-first" });
    at("2026-10-12T04:30:00Z");
    expect(await service.resolveCall("u-1", base, sdk)).toEqual({ kind: "room", token: "jwt", roomId: "room-first" });
  });

  it("is 'failed' when the room report is refused", async () => {
    const sdk = fakeSdk();
    repo.setRoom.mockRejectedValueOnce(new AppError("FORBIDDEN", "Not allowed"));
    at("2026-10-12T04:30:00Z");
    expect(await service.resolveCall("u-1", base, sdk)).toEqual({ kind: "unavailable", reason: "failed" });
  });

  it("lets the expert in five minutes early, but not earlier", async () => {
    const sdk = fakeSdk();
    const expert = { ...base, role: "expert" as const };
    at("2026-10-12T04:24:59Z");
    expect(await service.resolveCall("u-1", expert, sdk)).toMatchObject({ kind: "unavailable", reason: "early", opensAt: "2026-10-12T04:25:00.000Z" });
    at("2026-10-12T04:25:00Z");
    expect(await service.resolveCall("u-1", expert, sdk)).toMatchObject({ kind: "room" });
  });

  it("reuses the room the database already holds", async () => {
    const sdk = fakeSdk();
    at("2026-10-12T04:40:00Z");
    const out = await service.resolveCall("u-1", { ...base, room: "room-0" }, sdk);
    expect(out).toMatchObject({ kind: "room", roomId: "room-0" });
    expect(sdk.createRoom).not.toHaveBeenCalled();
  });
});

describe("join, clock and info", () => {
  it("join answers the stand-in room's link", async () => {
    repo.join.mockResolvedValueOnce({ ...base, provider: "LOCAL", url: "/call/abc-defg-hij/room" });
    expect(await service.join("ABC-DEFG-HIJ", user)).toEqual({ kind: "link", url: "/call/abc-defg-hij/room", external: false });
    expect(repo.join).toHaveBeenCalledWith("abc-defg-hij", "u-1");
  });

  it("a malformed slug is a 404 and never reaches the database", async () => {
    await expect(service.join("no", user)).rejects.toMatchObject({ code: "NOT_FOUND", message: "We couldn’t find that session." });
    await expect(service.clock("bad slug!", user)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(service.info("x", "u-1")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(repo.join).not.toHaveBeenCalled();
    expect(repo.clock).not.toHaveBeenCalled();
  });

  it("an account without an Advisory role is refused, as before", async () => {
    const none = { ...user, role: "NONE" };
    await expect(service.join("abc-defg-hij", none)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(service.clock("abc-defg-hij", none)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("clock passes the database's answer through", async () => {
    expect(await service.clock("abc-defg-hij", user)).toEqual({ endAt: base.endAt, extendedMin: 0, canExtend: false });
    expect(repo.clock).toHaveBeenCalledWith("abc-defg-hij", "u-1");
  });

  it("the database's refusal reaches the caller", async () => {
    repo.join.mockRejectedValueOnce(new AppError("CONFLICT", "This session is not confirmed"));
    await expect(service.info("abc-defg-hij", "u-1")).rejects.toMatchObject({ status: 409 });
  });
});
