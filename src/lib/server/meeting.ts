import { backend } from "./backend";
import { videoSdk, type VideoSdk } from "./videosdk";
import type { JoinInfo } from "@/lib/booking/types";

/**
 * What the call page can do for this person right now.
 *  - link: the stand-in room (LOCAL provider), our own page.
 *  - join: a VideoSDK room that is made or looked up when the person presses "Join now" (the page itself creates nothing).
 *  - room: the VideoSDK room and this person's token.
 *  - unavailable: not configured, failed, or too early for this person.
 */
export type CallLink =
  | { kind: "link"; url: string; external: boolean }
  | { kind: "join" }
  | { kind: "room"; token: string; roomId: string }
  | { kind: "unavailable"; reason: "not_configured" | "failed" | "early"; opensAt?: string };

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

/**
 * VideoSDK room (the Prebuilt room, as in GCODE Events). Either person may open it. The database still decides who may enter and when; every person gets their own short-lived token whose
 * participant id is "<bookingId>-<role>", valid only until the room closes. The database's provider list is LOCAL/ZOHO, so the room is
 * reported under ZOHO ("a real video service") with VideoSDK's room id.
 */
async function resolveVideoSdk(token: string, info: JoinInfo, vsdk: VideoSdk, serverKey: string, nowMs: number = Date.now()): Promise<CallLink> {
  // The database opens the window 10 minutes early for both people; here the booker is held back until the start, the expert until 5 minutes before.
  const opensAt = videoSdkOpensAt(info);
  if (nowMs < new Date(opensAt).getTime()) return { kind: "unavailable", reason: "early", opensAt };
  try {
    let room = info.room;
    if (!room) {
      const made = await vsdk.createRoom();
      const reported = await backend<{ ok: boolean }>(`/bookings/${info.bookingId}/room`, {
        body: { provider: "ZOHO", room: made, url: "https://videosdk.invalid/" },
        headers: { "X-Server-Key": serverKey },
        token,
      });
      if (!reported.ok) return { kind: "unavailable", reason: "failed" };
      // Two people can arrive together: the database keeps the first room. An unused empty room costs nothing, so a lost one is just dropped.
      const again = await backend<JoinInfo>(`/bookings/call/${info.slug}`, { token });
      room = again.ok ? again.data.room : undefined;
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
export async function resolveCall(token: string, info: JoinInfo, vsdk: VideoSdk | null = videoSdk()): Promise<CallLink> {
  if (info.state !== "OPEN") return { kind: "unavailable", reason: "failed" };
  if (info.provider === "LOCAL") return info.url ? { kind: "link", url: info.url, external: false } : { kind: "unavailable", reason: "failed" };

  const serverKey = process.env.MEETING_SERVER_KEY;
  if (!vsdk || !serverKey) return { kind: "unavailable", reason: "not_configured" };
  return resolveVideoSdk(token, info, vsdk, serverKey);
}
