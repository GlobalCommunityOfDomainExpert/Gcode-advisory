import "server-only";
import { ROLE_BY_NAME } from "../../../lib/profile/types";
import { videoSdk, type VideoSdk } from "../../../lib/server/videosdk";
import type { SessionUser } from "../../auth/session";
import { AppError } from "../../http/errors";
import { createMeetingRepository, type MeetingRepository } from "./meeting.repository";
import { CALL_SLUG, type CallClockInfo, type CallLink, type JoinAnswer, type JoinInfo } from "./meeting.schemas";

/** VideoSDK rooms: the expert may enter this long before the start; the booker only from the start. */
export const EXPERT_EARLY_MS = 5 * 60_000;

/** When this person may enter a VideoSDK room (ISO). The database's own window (10 minutes early) is wider and is not used for these rooms. */
export function videoSdkOpensAt(info: Pick<JoinInfo, "role" | "startAt">): string {
  return new Date(new Date(info.startAt).getTime() - (info.role === "expert" ? EXPERT_EARLY_MS : 0)).toISOString();
}

/** For the call page: for a video-service room it only says whether joining is possible; the room is made when "Join now" is pressed. */
export function previewCall(info: JoinInfo, vsdk: VideoSdk | null = videoSdk()): CallLink | null {
  if (info.provider !== "ZOHO") return null;
  return vsdk && process.env.MEETING_SERVER_KEY ? { kind: "join" } : { kind: "unavailable", reason: "not_configured" };
}

/** A malformed slug is answered like an unknown one. */
function checkSlug(slug: string): string {
  const s = slug.toLowerCase();
  if (!CALL_SLUG.test(s)) throw new AppError("NOT_FOUND", "We couldn’t find that session.");
  return s;
}

/** The old routes' requireProfile(): signed in, and with one of Advisory's roles. */
function requireRole(user: SessionUser): void {
  if (!ROLE_BY_NAME[user.role]) throw AppError.forbidden("Finish choosing who you are first.");
}

export function createMeetingService(repo: MeetingRepository = createMeetingRepository()) {
  /**
   * VideoSDK room (the Prebuilt room, as in GCODE Events). Either person may open it. The database still decides who may enter and when; every
   * person gets their own short-lived token whose participant id is "<bookingId>-<role>", valid only until the room closes. The database's
   * provider list is LOCAL/ZOHO, so the room is reported under ZOHO ("a real video service") with VideoSDK's room id.
   */
  async function resolveVideoSdk(userId: string, info: JoinInfo, vsdk: VideoSdk, serverKey: string, nowMs: number = Date.now()): Promise<CallLink> {
    // The database opens the window 10 minutes early for both people; here the booker is held back until the start, the expert until 5 minutes before.
    const opensAt = videoSdkOpensAt(info);
    if (nowMs < new Date(opensAt).getTime()) return { kind: "unavailable", reason: "early", opensAt };
    try {
      let room = info.room;
      if (!room) {
        const made = await vsdk.createRoom();
        await repo.setRoom(info.bookingId, made, serverKey);
        // Two people can arrive together: the database keeps the first room. An unused empty room costs nothing, so a lost one is just dropped.
        room = (await repo.join(info.slug, userId).catch(() => null))?.room;
        if (!room) return { kind: "unavailable", reason: "failed" };
      }
      const ttl = Math.max(120, Math.min(6 * 3600, Math.floor((new Date(info.closesAt).getTime() - Date.now()) / 1000)));
      return { kind: "room", roomId: room, token: vsdk.tokenFor(room, info.role, `${info.bookingId}-${info.role}`, ttl) };
    } catch {
      return { kind: "unavailable", reason: "failed" };
    }
  }

  /**
   * Turns "the room is open for this person" (the database's answer) into what to show.
   *  - LOCAL provider: the database already made the room; its link is our own stand-in page.
   *  - ZOHO provider (the database's name for "a real video service"): a VideoSDK room, made by whoever arrives first. The room is
   *    reported to the database with the server key, and the first report wins.
   */
  async function resolveCall(userId: string, info: JoinInfo, vsdk: VideoSdk | null = videoSdk()): Promise<CallLink> {
    if (info.state !== "OPEN") return { kind: "unavailable", reason: "failed" };
    if (info.provider === "LOCAL") return info.url ? { kind: "link", url: info.url, external: false } : { kind: "unavailable", reason: "failed" };

    const serverKey = process.env.MEETING_SERVER_KEY;
    if (!vsdk || !serverKey) return { kind: "unavailable", reason: "not_configured" };
    return resolveVideoSdk(userId, info, vsdk, serverKey);
  }

  return {
    resolveCall,

    /** For the call pages: whether the room is open for this person. The database decides who may enter and when. */
    async info(slug: string, userId: string): Promise<JoinInfo> {
      return repo.join(checkSlug(slug), userId);
    },

    /** The session's current end, for the call page's countdown (the expert may have extended it). Read-only: it does not count as joining. */
    async clock(slug: string, user: SessionUser): Promise<CallClockInfo> {
      requireRole(user);
      return repo.clock(checkSlug(slug), user.userId);
    },

    /**
     * "Join now". The database decides who may enter and when; this makes or looks up the VideoSDK room and answers with this person's
     * token for it (or the stand-in room's link).
     */
    async join(slug: string, user: SessionUser): Promise<JoinAnswer> {
      requireRole(user);
      const info = await repo.join(checkSlug(slug), user.userId);
      const link = await resolveCall(user.userId, info);
      if (link.kind === "link") return { kind: "link", url: link.url, external: link.external };
      if (link.kind === "room") return { kind: "room", token: link.token, roomId: link.roomId };
      if (link.kind === "join") return { kind: "unavailable", reason: "failed" };
      return link;
    },
  };
}

export type MeetingService = ReturnType<typeof createMeetingService>;

export const meetingService = createMeetingService();
