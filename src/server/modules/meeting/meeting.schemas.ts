// The API contract for the call room, shared with the browser (no server imports here).
import { z } from "zod";

export type { CallClockInfo, JoinInfo } from "../../../lib/booking/types";

/** A session's call slug, as it appears in /call/<slug>. Anything else is a plain "not found". */
export const CALL_SLUG = /^[a-z0-9-]{8,20}$/;

// The slug is checked in the service, so a malformed one is a 404 like an unknown one (not a 400).
export const callSlugParamsSchema = z.object({ slug: z.string().max(200).transform((s) => s.toLowerCase()) });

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

/** POST /api/v1/call/:slug/join → the link to show, the room and token, or why not. */
export type JoinAnswer = Exclude<CallLink, { kind: "join" }>;

/** The rows the attendance job works through: ended, video-vendor, no report yet. */
export interface PendingAttendance {
  bookingId: number;
  room: string;
}
