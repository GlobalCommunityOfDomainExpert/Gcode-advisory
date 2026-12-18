// Browser side of the call room API (/api/v1/call). Errors throw ApiError.
import type { CallClockInfo, JoinAnswer } from "@/server/modules/meeting/meeting.schemas";
import { v1Request } from "./client";

export type { JoinAnswer };

/** The session's current end and whether this person may extend it. Read-only. */
export const getCallClock = (slug: string) => v1Request<CallClockInfo>(`/call/${encodeURIComponent(slug)}/clock`, { cache: "no-store" });

/** "Join now" for a video-service room: makes or finds the room and answers with the link to show. */
export const joinCall = (slug: string) => v1Request<JoinAnswer>(`/call/${encodeURIComponent(slug)}/join`, { method: "POST" });
