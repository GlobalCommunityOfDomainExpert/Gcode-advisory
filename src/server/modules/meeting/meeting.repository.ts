import "server-only";
import { backend } from "../../../lib/server/backend";
import { getSession } from "../../../lib/server/session";
import { userExists } from "../../auth/user-exists";
import { isPostgres } from "../../db/dialect";
import { transaction, type TransactionHandle } from "../../db/transaction";
import { AppError } from "../../http/errors";
import { ServiceError } from "../../http/service-error";
import { toId } from "../booking/core";
import * as session from "../booking/session";
import type { Attendance } from "../../../lib/server/participants";
import type { CallClockInfo, JoinInfo, PendingAttendance } from "./meeting.schemas";

// The call room's database calls (GCODE_MEETING_API and GCODE_EXTEND_API).
//  - Postgres: the TypeScript port in modules/booking/session.ts, one transaction each.
//  - Oracle: the PL/SQL blocks, through backend() as before (src/server/db/routes.ts).
// Either way a refusal comes back as an AppError with the status the old routes answered with.

/** The same wording and statuses the old routes' relayError() gave. */
export function toMeetingError(status: number, message: string): AppError {
  if (status === 401) return AppError.unauthenticated("Please sign in again.");
  // A bare status comes back as "HTTP 404": not a message anyone should read.
  const text = /^HTTP \d+$/.test(message) ? "We couldn’t find that." : message;
  if (status === 400) return AppError.badRequest(text);
  if (status === 403) return AppError.forbidden(text);
  if (status === 404) return new AppError("NOT_FOUND", text);
  if (status === 409) return new AppError("CONFLICT", text);
  return new AppError("UNAVAILABLE", "Something went wrong. Please try again.");
}

/** Postgres: one transaction; a business-rule refusal becomes an AppError. */
async function onPostgres<T>(work: (tx: TransactionHandle) => Promise<unknown>): Promise<T> {
  try {
    return (await transaction(work)) as T;
  } catch (err) {
    if (err instanceof ServiceError) throw toMeetingError(err.status, err.message);
    throw err;
  }
}

/** Postgres: what the old ported router checked before a user's call: the signed-in user must still exist. */
async function requireUser(userId: string): Promise<void> {
  if (!(await userExists(userId))) throw AppError.unauthenticated("Please sign in again.");
}

/**
 * Oracle: backend() identifies the caller by their session token. It is this request's cookie, and it must belong to the
 * user the call is made for.
 */
async function tokenOf(userId: string): Promise<string> {
  const current = await getSession();
  if (!current || current.userId !== userId) throw AppError.unauthenticated("Please sign in again.");
  return current.token;
}

async function onOracle<T>(path: string, options: Parameters<typeof backend>[1] = {}): Promise<T> {
  const res = await backend<T>(path, options);
  if (!res.ok) throw toMeetingError(res.status, res.message);
  return res.data;
}

const serverKeyHeader = (serverKey: string) => ({ "X-Server-Key": serverKey });

export function createMeetingRepository() {
  return {
    /** Whether the room is open for this person; records the visit while it is open (and makes the LOCAL room). */
    async join(slug: string, userId: string): Promise<JoinInfo> {
      if (isPostgres()) {
        await requireUser(userId);
        return onPostgres((tx) => session.join(tx, slug, userId));
      }
      return onOracle(`/bookings/call/${slug}`, { token: await tokenOf(userId) });
    },

    /** The session's current end and whether this person may extend it. Read-only. */
    async clock(slug: string, userId: string): Promise<CallClockInfo> {
      if (isPostgres()) {
        await requireUser(userId);
        return onPostgres((tx) => session.clock(tx, slug, userId));
      }
      return onOracle(`/bookings/call/${slug}/clock`, { token: await tokenOf(userId) });
    },

    /** Reports a VideoSDK room with the server key. The first report wins; later ones change nothing. */
    async setRoom(bookingId: number, room: string, serverKey: string): Promise<void> {
      const body = { provider: "ZOHO", room, url: "https://videosdk.invalid/" };
      if (isPostgres()) {
        await onPostgres((tx) => session.setRoom(tx, serverKey, bookingId, body));
        return;
      }
      await onOracle(`/bookings/${bookingId}/room`, { body, headers: serverKeyHeader(serverKey) });
    },

    /** Hands the video vendor's attendance report to the database, which settles the booking on its next sweep. */
    async reportAttendance(bookingId: number | string, summary: Attendance, serverKey: string): Promise<void> {
      if (isPostgres()) {
        await onPostgres((tx) => session.reportAttendance(tx, serverKey, toId(String(bookingId)), () => ({ ...summary })));
        return;
      }
      await onOracle(`/bookings/${bookingId}/attendance`, { body: summary, headers: serverKeyHeader(serverKey) });
    },

    /** The sessions the attendance job should look at. */
    async pendingAttendance(serverKey: string): Promise<PendingAttendance[]> {
      if (isPostgres()) return onPostgres((tx) => session.pendingAttendance(tx, serverKey));
      return onOracle("/bookings/pending-attendance", { headers: serverKeyHeader(serverKey) });
    },
  };
}

export type MeetingRepository = ReturnType<typeof createMeetingRepository>;

export const meetingRepository = createMeetingRepository();
