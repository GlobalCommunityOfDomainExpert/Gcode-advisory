import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VideoSdk } from "./videosdk";
import type { MeetingRepository } from "../../server/modules/meeting/meeting.repository";

// The repository is passed in each test; this keeps the real one (and the database) out of the import graph.
vi.mock("../../server/modules/meeting/meeting.repository", () => ({ meetingRepository: {} }));
vi.mock("./videosdk", async (orig) => ({ ...(await orig<typeof import("./videosdk")>()), videoSdk: () => null }));

import { pendingAttendance, syncAttendance } from "./attendance";

const client = (rows: unknown[]) => ({ getParticipants: vi.fn(async () => rows) }) as unknown as VideoSdk;

const fakeRepo = () => {
  const repo = {
    reportAttendance: vi.fn(async () => undefined),
    pendingAttendance: vi.fn(async () => [{ bookingId: 1, room: "a" }]),
  };
  return repo as typeof repo & MeetingRepository;
};

let repo: ReturnType<typeof fakeRepo>;

beforeEach(() => {
  repo = fakeRepo();
  process.env.MEETING_SERVER_KEY = "key-1";
});
afterEach(() => {
  delete process.env.MEETING_SERVER_KEY;
});

describe("syncAttendance", () => {
  it("reports both roles with the server key", async () => {
    const rows = [{ role: "host", joinTime: 1000, leaveTime: 301000, duration: 300000 }];
    expect(await syncAttendance(7, "mk-1", client(rows), repo)).toBe(true);
    const [id, summary, key] = repo.reportAttendance.mock.calls[0] as unknown as [number, { expert: { seconds: number }; requester: unknown }, string];
    expect(id).toBe(7);
    expect(key).toBe("key-1");
    expect(summary.expert.seconds).toBe(300);
    expect(summary.requester).toEqual({ seconds: 0, firstAt: null, lastAt: null });
  });

  it("does nothing without a client or a key, and survives a vendor failure", async () => {
    expect(await syncAttendance(7, "mk-1", null, repo)).toBe(false);
    delete process.env.MEETING_SERVER_KEY;
    expect(await syncAttendance(7, "mk-1", client([]), repo)).toBe(false);
    process.env.MEETING_SERVER_KEY = "key-1";
    const broken = { getParticipants: vi.fn(async () => { throw new Error("down"); }) } as unknown as VideoSdk;
    expect(await syncAttendance(7, "mk-1", broken, repo)).toBe(false);
    expect(repo.reportAttendance).not.toHaveBeenCalled();
  });

  it("is false when the database refuses", async () => {
    repo.reportAttendance.mockRejectedValue(new Error("Not allowed"));
    expect(await syncAttendance(7, "mk-1", client([]), repo)).toBe(false);
  });
});

describe("pendingAttendance", () => {
  it("asks the database with the server key", async () => {
    expect(await pendingAttendance(repo)).toEqual([{ bookingId: 1, room: "a" }]);
    expect(repo.pendingAttendance).toHaveBeenCalledWith("key-1");
  });
  it("is null without a key or when the database fails", async () => {
    repo.pendingAttendance.mockRejectedValue(new Error("x"));
    expect(await pendingAttendance(repo)).toBeNull();
    delete process.env.MEETING_SERVER_KEY;
    expect(await pendingAttendance(repo)).toBeNull();
  });
});
