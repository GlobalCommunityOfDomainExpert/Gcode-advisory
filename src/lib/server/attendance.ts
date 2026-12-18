import { meetingRepository, type MeetingRepository } from "../../server/modules/meeting/meeting.repository";
import type { PendingAttendance } from "../../server/modules/meeting/meeting.schemas";
import { summarizeParticipants } from "./participants";
import { videoSdk, type VideoSdk } from "./videosdk";

/**
 * Fetches the video vendor's report for one ended session and hands it to the database, which settles the booking
 * (ATTENDED or a no-show) on its next sweep. Both roles are always reported, with 0 seconds when nobody of that role came.
 * Returns true when the report was delivered.
 */
export async function syncAttendance(
  bookingId: number | string,
  room: string,
  client: VideoSdk | null = videoSdk(),
  repo: MeetingRepository = meetingRepository,
): Promise<boolean> {
  const serverKey = process.env.MEETING_SERVER_KEY;
  if (!client || !serverKey) return false;
  try {
    const summary = summarizeParticipants(await client.getParticipants(room));
    await repo.reportAttendance(bookingId, summary, serverKey);
    return true;
  } catch {
    return false;
  }
}

/** The sessions a scheduled job should look at: ended, video-vendor, no report yet. */
export async function pendingAttendance(repo: MeetingRepository = meetingRepository): Promise<PendingAttendance[] | null> {
  const serverKey = process.env.MEETING_SERVER_KEY;
  if (!serverKey) return null;
  return repo.pendingAttendance(serverKey).catch(() => null);
}
