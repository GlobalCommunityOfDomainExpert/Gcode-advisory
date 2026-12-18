import "server-only";
import { AppError } from "@/server/http/errors";
import { ServiceError } from "@/server/http/service-error";
import { userExists } from "@/server/auth/user-exists";
import { toId, type Body, type Tx } from "./core";
import * as lifecycle from "./lifecycle";
import * as money from "./money";
import * as rescue from "./rescue";
import * as reschedule from "./reschedule";
import * as session from "./session";
import * as view from "./view";
import { parseDay } from "../slots/slots.schemas";
import { slotsService } from "../slots/slots.service";
import { runAsUser, toAppError, unwrap } from "./booking.repository";
import {
  bookingReasonSchema,
  type BookingActionBody,
  type BookingList,
  type BookingRating,
  type BookingReason,
  type BookingView,
  type CallClockInfo,
  type CancelQuote,
  type CreateBookingBody,
  type DayCount,
  type DaysQuery,
  type NextDay,
  type NextQuery,
  type ProblemReport,
  type ProposeRescheduleBody,
  type RateBookingBody,
  type RebookRescueBody,
  type Receipt,
  type ReportBookingBody,
  type RescheduleVerb,
  type RescueOptions,
  type Slot,
  type SlotsQuery,
} from "./booking.schemas";

// Booking reads, writes and lifecycle for /api/v1/booking/** and the server components. Each call runs the TypeScript port
// on Postgres and the PL/SQL route on Oracle (booking.repository.ts); the rules and messages stay theirs. Throws AppError.
// `userId` always comes from the session.

type Action = "accept" | "decline" | "cancel";

/** Slots are TypeScript on both databases (the slots repository is portable), as backend() ran them. */
async function slotCall<T>(userId: string, run: () => Promise<T>): Promise<T> {
  if (!(await userExists(userId))) throw new AppError("UNAUTHENTICATED", "Please sign in again.");
  try {
    return await run();
  } catch (err) {
    if (err instanceof ServiceError) throw toAppError({ ok: false, status: err.status, message: err.message });
    throw err;
  }
}

const POST = "POST" as const;
const GET = "GET" as const;

export const bookingService = {
  // ── slots ──────────────────────────────────────────────────────────────
  /** How many open slots each day has, for greying out the calendar. */
  async days(userId: string, q: DaysQuery): Promise<{ days: DayCount[] }> {
    return { days: await slotCall(userId, () => slotsService.days(q.service, parseDay(q.from), q.span)) };
  },

  /** Open times for one service on one day. */
  async slots(userId: string, q: SlotsQuery): Promise<{ slots: Slot[] }> {
    return { slots: await slotCall(userId, () => slotsService.slots(q.service, parseDay(q.day))) };
  },

  /** The first three days (within 45) that have a slot. */
  async next(userId: string, q: NextQuery): Promise<{ days: NextDay[] }> {
    return { days: await slotCall(userId, () => slotsService.nextAvailable(q.service, null)) };
  },

  // ── reads ──────────────────────────────────────────────────────────────
  /** One booking, for either of its two people. */
  async get(userId: string, id: string): Promise<BookingView> {
    return unwrap(await runAsUser<BookingView>(userId, (tx) => view.getBooking(tx, toId(id), userId), { method: GET, path: `/bookings/${id}` }));
  },

  /** The caller's bookings on one tab, with the counts for every tab. */
  async list(userId: string, { tab, skip, len }: { tab: string; skip?: number; len: number }): Promise<BookingList> {
    const path = `/bookings/me?tab=${tab}${skip === undefined ? "" : `&page_skip=${skip}`}&page_len=${len}`;
    return unwrap(await runAsUser<BookingList>(userId, (tx) => view.listBookings(tx, userId, null, tab, skip ?? 0, len), { method: GET, path }));
  },

  /** The pick list of decline, cancel and reschedule reasons. */
  async reasons(userId: string): Promise<BookingReason[]> {
    return unwrap(await runAsUser<BookingReason[]>(userId, (tx) => view.reasons(tx), { method: GET, path: "/bookings/reasons" }));
  },

  /** The receipt for a paid booking (the booker) or the earnings line (the expert). */
  async receipt(userId: string, id: string): Promise<Receipt> {
    return unwrap(await runAsUser<Receipt>(userId, (tx) => money.receipt(tx, toId(id), userId), { method: GET, path: `/bookings/${id}/receipt` }));
  },

  /** What cancelling would cost right now. Read-only. */
  async cancelQuote(userId: string, id: string): Promise<CancelQuote> {
    return unwrap(await runAsUser<CancelQuote>(userId, (tx) => lifecycle.quoteCancel(tx, toId(id), userId), { method: GET, path: `/bookings/${id}/cancel-quote` }));
  },

  /** What the booker can pick instead of a refund. Only the booker, only while the choice is open. */
  async rescueOptions(userId: string, id: string): Promise<RescueOptions> {
    return unwrap(await runAsUser<RescueOptions>(userId, (tx) => rescue.options(tx, toId(id), userId), { method: GET, path: `/bookings/${id}/rescue` }));
  },

  // ── writes ─────────────────────────────────────────────────────────────
  /** A new booking. Paid ones come back PENDING_PAYMENT with a 15-minute hold. */
  async create(userId: string, body: CreateBookingBody): Promise<BookingView> {
    const payload: Body = { serviceId: body.serviceId, startAt: body.startAt, note: body.note };
    return unwrap(await runAsUser<BookingView>(userId, (tx) => lifecycle.createBooking(tx, userId, () => payload), { method: POST, path: "/bookings", body: payload }));
  },

  /** accept, decline or cancel. decline and cancel need a reason from the pick list. */
  async act(userId: string, id: string, action: Action, body: BookingActionBody): Promise<BookingView> {
    const payload: Body = action === "accept" ? {} : bookingReasonSchema.parse(body);
    const pg = (tx: Tx) =>
      action === "accept" ? lifecycle.accept(tx, toId(id), userId) : action === "decline" ? lifecycle.decline(tx, toId(id), userId, payload) : lifecycle.cancel(tx, toId(id), userId, payload);
    return unwrap(await runAsUser<BookingView>(userId, pg, { method: POST, path: `/bookings/${id}/${action}`, body: payload }));
  },

  /** The booker rates a completed session, once. */
  async rate(userId: string, id: string, body: RateBookingBody): Promise<BookingRating> {
    const payload: Body = { stars: body.stars, comment: body.comment };
    return unwrap(await runAsUser<BookingRating>(userId, (tx) => session.rate(tx, toId(id), userId, payload), { method: POST, path: `/bookings/${id}/rate`, body: payload }));
  },

  /** Either person reports a problem, once. */
  async report(userId: string, id: string, body: ReportBookingBody): Promise<ProblemReport> {
    const payload: Body = { type: body.type, note: body.note };
    return unwrap(await runAsUser<ProblemReport>(userId, (tx) => session.report(tx, toId(id), userId, payload), { method: POST, path: `/bookings/${id}/report`, body: payload }));
  },

  /** The expert gives a running session 15 more minutes. */
  async extend(userId: string, id: string): Promise<CallClockInfo> {
    return unwrap(await runAsUser<CallClockInfo>(userId, (tx) => session.extend(tx, toId(id), userId), { method: POST, path: `/bookings/${id}/extend`, body: {} }));
  },

  /** Suggest a new time; the other person accepts or declines. */
  async proposeReschedule(userId: string, id: string, body: ProposeRescheduleBody): Promise<BookingView> {
    const payload: Body = { startAt: body.startAt, reason: body.reason, note: body.note };
    return unwrap(await runAsUser<BookingView>(userId, (tx) => reschedule.propose(tx, toId(id), userId, () => payload), { method: POST, path: `/bookings/${id}/reschedule`, body: payload }));
  },

  /** Answer a suggested time (accept, decline) or take it back (withdraw). */
  async answerReschedule(userId: string, id: string, verb: RescheduleVerb): Promise<BookingView> {
    return unwrap(await runAsUser<BookingView>(userId, (tx) => reschedule[verb](tx, toId(id), userId), { method: POST, path: `/bookings/${id}/reschedule/${verb}`, body: {} }));
  },

  /** Keep the paid session: the same booking becomes a request to that expert at that time. */
  async rebookRescue(userId: string, id: string, body: RebookRescueBody): Promise<BookingView> {
    const payload: Body = { serviceId: body.serviceId, startAt: body.startAt };
    return unwrap(await runAsUser<BookingView>(userId, (tx) => rescue.rebook(tx, toId(id), userId, () => payload), { method: POST, path: `/bookings/${id}/rescue/rebook`, body: payload }));
  },

  /** "No thanks, refund me": the refund starts now. */
  async refundRescue(userId: string, id: string): Promise<BookingView> {
    return unwrap(await runAsUser<BookingView>(userId, (tx) => rescue.refundNow(tx, toId(id), userId), { method: POST, path: `/bookings/${id}/rescue/refund`, body: {} }));
  },
};

export type Attempt<T> = { ok: true; data: T } | { ok: false; status: number };

/**
 * For server components, which show their own empty states: the data, or the refusal's status. Anything that is not a
 * refusal is logged here, as route() would.
 */
export async function attempt<T>(work: Promise<T>): Promise<Attempt<T>> {
  try {
    return { ok: true, data: await work };
  } catch (err) {
    if (err instanceof AppError) return { ok: false, status: err.status };
    console.error("[booking]", (err as Error).message);
    return { ok: false, status: 500 };
  }
}
