/**
 * Browser side of the booking API: /api/v1/booking, /api/v1/payments and /api/v1/payout, through v1Request (which unwraps the
 * envelope). The call room's two routes (/api/call/*) have not moved yet and still use call().
 */
import type { BookingAction, CallClockInfo, CancelQuote, RescueOptions, BookingRating, BookingView, DayCount, NextDay, PaymentOrder, PayoutAccount, ProblemReport, ReportType, Slot } from "./types";
import type { PaymentVerification } from "@/server/modules/payments/payments.schemas";
import { ApiError, v1Request } from "../api/client";
import { withBase } from "../base-path";

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data?: T;
  /** Safe, user-facing text. */
  error?: string;
}

type V1Options = { method?: "GET" | "POST" | "PUT"; body?: unknown; query?: Record<string, string | number | undefined> };

/**
 * An /api/v1 call as an ApiResult, so the components keep reading `ok`, `status` and `error`. The fetch itself is not aborted
 * (v1Request takes no signal); an answer that arrives after `signal` was aborted is reported as not ok.
 */
async function v1<T>(path: string, options: V1Options = {}, signal?: AbortSignal): Promise<ApiResult<T>> {
  try {
    const data = await v1Request<T>(path, { ...options, cache: "no-store" });
    if (signal?.aborted) return { ok: false, status: 0, error: "Cancelled." };
    return { ok: true, status: 200, data };
  } catch (e) {
    if (!(e instanceof ApiError)) return { ok: false, status: 0, error: "Network problem. Check your connection and try again." };
    // an error envelope carries a message written for people; a bare status (a proxy, a crash) does not
    const fallback = e.status === 429 ? "Too many requests. Please wait a moment." : "Something went wrong. Please try again.";
    return { ok: false, status: e.status, error: e.code ? e.message : fallback };
  }
}

/** The old-style call, for the routes that are not under /api/v1 yet (the call room). */
async function call<T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  try {
    const res = await fetch(withBase(path), { credentials: "same-origin", cache: "no-store", ...init });
    const json = (await res.json().catch(() => null)) as ({ error?: string } & T) | null;
    if (!res.ok) {
      const fallback = res.status === 429 ? "Too many requests. Please wait a moment." : "Something went wrong. Please try again.";
      return { ok: false, status: res.status, error: json?.error ?? fallback };
    }
    return { ok: true, status: res.status, data: json as T };
  } catch {
    return { ok: false, status: 0, error: "Network problem. Check your connection and try again." };
  }
}

const post = (path: string, body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const getDays = (service: number, from: string, span: number, signal?: AbortSignal) =>
  v1<{ days: DayCount[] }>("/booking/days", { query: { service, from, span } }, signal);

export const getSlots = (service: number, day: string, signal?: AbortSignal) => v1<{ slots: Slot[] }>("/booking/slots", { query: { service, day } }, signal);

export const getNext = (service: number, signal?: AbortSignal) => v1<{ days: NextDay[] }>("/booking/next", { query: { service } }, signal);

export const createBooking = (body: { serviceId: number; startAt: string; note: string }) => v1<BookingView>("/booking", { method: "POST", body });

export const startPayment = (bookingId: number) => v1<PaymentOrder>(`/booking/${bookingId}/pay`, { method: "POST", body: {} });

/** Test gateway only: pretend the customer paid ("SUCCESS") or that the payment was declined ("FAILURE"). */
export const confirmStubPayment = (orderId: string, outcome: "SUCCESS" | "FAILURE") =>
  v1<BookingView>("/payments/stub-confirm", { method: "POST", body: { orderId, outcome } });

/** After the hosted checkout: the server asks the gateway what happened and answers with the booking as it now stands. */
export const verifyPayment = (orderId: string) => v1<PaymentVerification>("/payments/verify", { method: "POST", body: { orderId } });

/** Accept needs no reason; decline and cancel take a code from the pick list and, for "Other", a note. */
export const actOnBooking = (id: number, action: BookingAction, reason?: { reason: string; note: string }) =>
  v1<BookingView>(`/booking/${id}/${action}`, { method: "POST", body: reason ?? {} });

/** What cancelling would cost right now (the refund and any part that is kept). Read-only. */
export const getCancelQuote = (id: number, signal?: AbortSignal) => v1<CancelQuote>(`/booking/${id}/cancel-quote`, {}, signal);

/** A paid session the expert could not keep: what the booker can pick instead of a refund. */
export const getRescueOptions = (id: number, signal?: AbortSignal) => v1<RescueOptions>(`/booking/${id}/rescue`, {}, signal);

/** Keep the paid session: the same booking becomes a request to that expert at that time. */
export const rebookRescue = (id: number, body: { serviceId: number; startAt: string }) => v1<BookingView>(`/booking/${id}/rescue/rebook`, { method: "POST", body });

/** "No thanks, refund me": the refund starts now. */
export const refundRescue = (id: number) => v1<BookingView>(`/booking/${id}/rescue/refund`, { method: "POST", body: {} });

/** Suggest a new time for a confirmed session. The other person has to accept; the original time stands until then. */
export const proposeReschedule = (id: number, body: { startAt: string; reason: string; note: string }) =>
  v1<BookingView>(`/booking/${id}/reschedule`, { method: "POST", body });

/** Answer a suggested time: the other person accepts or declines; the person who suggested it can withdraw. */
export const answerReschedule = (id: number, verb: "accept" | "decline" | "withdraw") =>
  v1<BookingView>(`/booking/${id}/reschedule/${verb}`, { method: "POST", body: {} });

/** The booker rates a completed session: 1 to 5 stars and an optional comment. Once only. */
export const rateBooking = (id: number, body: { stars: number; comment: string }) => v1<BookingRating>(`/booking/${id}/rate`, { method: "POST", body });

/** Either person reports a problem. Support decides; nothing is refunded before that. */
export const reportBooking = (id: number, body: { type: ReportType; note: string }) => v1<ProblemReport>(`/booking/${id}/report`, { method: "POST", body });

/** The expert adds 15 minutes to the running session (free; twice at most). */
export const extendSession = (id: number) => v1<CallClockInfo>(`/booking/${id}/extend`, { method: "POST", body: {} });

/** The expert's payout account: the details go to our payment partner once; only a masked label comes back. */
export const savePayoutAccount = (body: { method: "UPI" | "BANK"; holderName: string; upiId?: string; accountNo?: string; ifsc?: string }) =>
  v1<PayoutAccount>("/payout/account", { method: "PUT", body });

/** The session's current end and whether this person may extend it. Read-only. */
export const getCallClock = (slug: string) => call<CallClockInfo>(`/api/call/${slug}/clock`);

/** "Join now" for a video-service room: makes or finds the room and answers with the link to show. */
export type JoinAnswer = { kind: "link"; url: string; external: boolean } | { kind: "room"; token: string; roomId: string } | { kind: "unavailable"; reason: "not_configured" | "failed" | "early"; opensAt?: string };
export const joinCall = (slug: string) => call<JoinAnswer>(`/api/call/${slug}/join`, post("", {}));
