import { z } from "zod";
import { REPORT_TYPES } from "../../../lib/booking/types";

// API contract for /api/v1/booking/**, shared with the browser (no server imports here).
// The checks and messages are the ones the old /api/booking routes made (src/lib/server/booking.ts: isNumericId, isDay,
// isInstant). Who may do what, and whether a time is really on offer, stays with the booking backend (the TypeScript
// services on Postgres, gcode_booking_api on Oracle).

export type {
  BookingList,
  BookingRating,
  BookingReason,
  BookingView,
  CallClockInfo,
  CancelQuote,
  DayCount,
  NextDay,
  ProblemReport,
  Receipt,
  RescueOptions,
  Slot,
} from "../../../lib/booking/types";

/** A plain database id: digits only, so it is safe to put in a backend path. */
export const NUMERIC_ID = /^\d{1,18}$/;
/** A calendar day: YYYY-MM-DD. */
export const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** An ISO instant as the backend writes them: 2026-10-20T04:30:00Z. */
export const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const REASON = /^[A-Z_]{3,40}$/;

/** A text field as the old routes read it: anything but a string is empty, and it is trimmed. */
const trimmed = z.unknown().optional().transform((v) => (typeof v === "string" ? v.trim() : ""));
/** A digits-only id from the query string or a body, where a JSON number is accepted too. */
const numericId = (message: string) =>
  z
    .union([z.string(), z.number()])
    .transform(String)
    .pipe(z.string().regex(NUMERIC_ID, message));

// ── params ──────────────────────────────────────────────────────────────

export const bookingIdParamsSchema = z.object({ id: z.string().regex(NUMERIC_ID, "We couldn’t find that booking.") });

export const BOOKING_ACTIONS = ["accept", "decline", "cancel"] as const;
export const bookingActionParamsSchema = bookingIdParamsSchema.extend({
  action: z.enum(BOOKING_ACTIONS, { message: "We couldn’t find that booking." }),
});

export const RESCHEDULE_VERBS = ["accept", "decline", "withdraw"] as const;
export type RescheduleVerb = (typeof RESCHEDULE_VERBS)[number];
export const rescheduleVerbParamsSchema = bookingIdParamsSchema.extend({
  verb: z.enum(RESCHEDULE_VERBS, { message: "We couldn’t find that booking." }),
});

// ── slots (GET /booking/days, /booking/slots, /booking/next) ────────────

export const daysQuerySchema = z.object({
  service: z.string({ message: "Choose a service and a month." }).regex(NUMERIC_ID, "Choose a service and a month."),
  from: z.string({ message: "Choose a service and a month." }).regex(DAY, "Choose a service and a month."),
  span: z.coerce.number().int("Choose a service and a month.").min(1, "Choose a service and a month.").max(62, "Choose a service and a month.").default(31),
});
export type DaysQuery = z.infer<typeof daysQuerySchema>;

export const slotsQuerySchema = z.object({
  service: z.string({ message: "Choose a service and a day." }).regex(NUMERIC_ID, "Choose a service and a day."),
  day: z.string({ message: "Choose a service and a day." }).regex(DAY, "Choose a service and a day."),
});
export type SlotsQuery = z.infer<typeof slotsQuerySchema>;

export const nextQuerySchema = z.object({
  service: z.string({ message: "Choose a service." }).regex(NUMERIC_ID, "Choose a service."),
});
export type NextQuery = z.infer<typeof nextQuerySchema>;

// ── writes ──────────────────────────────────────────────────────────────

/** POST /booking { serviceId, startAt, note }. Paid ones come back PENDING_PAYMENT with a 15-minute hold. */
export const createBookingSchema = z.object({
  serviceId: numericId("Choose a service and a time.").transform(Number),
  startAt: z.string({ message: "Choose a service and a time." }).regex(INSTANT, "Choose a service and a time."),
  note: trimmed
    .pipe(z.string().min(10, "Write at least 10 characters to the expert.").max(1000, "Your message is too long (1000 characters at most).")),
});
export type CreateBookingBody = z.infer<typeof createBookingSchema>;

/** POST /booking/:id/{accept|decline|cancel}. The body is read for every action; only decline and cancel use it. */
export const bookingActionBodySchema = z.object({ reason: trimmed, note: trimmed });
export type BookingActionBody = z.infer<typeof bookingActionBodySchema>;

/** decline and cancel: a code from the pick list and an optional note. */
export const bookingReasonSchema = z.object({
  reason: z.string().regex(REASON, "Choose a reason."),
  note: z.string().max(500, "The note is too long (500 characters at most)."),
});

/** POST /booking/:id/rate { stars: 1-5, comment? } */
export const rateBookingSchema = z.object({
  stars: z.number({ message: "Choose 1 to 5 stars." }).int("Choose 1 to 5 stars.").min(1, "Choose 1 to 5 stars.").max(5, "Choose 1 to 5 stars."),
  comment: trimmed.pipe(z.string().max(500, "The comment is too long (500 characters at most).")),
});
export type RateBookingBody = z.infer<typeof rateBookingSchema>;

/** POST /booking/:id/report { type, note? } */
export const reportBookingSchema = z
  .object({
    type: trimmed.pipe(z.string().refine((t) => REPORT_TYPES.some((r) => r.value === t), "Choose what went wrong.")),
    note: trimmed.pipe(z.string().max(1000, "The note is too long (1000 characters at most).")),
  })
  .refine((b) => b.type !== "OTHER" || b.note.length >= 5, { message: "Please say what happened (at least 5 characters).", path: ["note"] });
export type ReportBookingBody = z.infer<typeof reportBookingSchema>;

/** POST /booking/:id/reschedule { startAt, reason, note? } */
export const proposeRescheduleSchema = z.object({
  startAt: trimmed.pipe(
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/, "Choose a new time.")
      .refine((v) => !Number.isNaN(Date.parse(v)), "Choose a new time."),
  ),
  reason: trimmed.pipe(z.string().regex(REASON, "Choose a reason.")),
  note: trimmed.pipe(z.string().max(500, "The note is too long (500 characters at most).")),
});
export type ProposeRescheduleBody = z.infer<typeof proposeRescheduleSchema>;

/** POST /booking/:id/rescue/rebook { serviceId, startAt }: keep the paid session with that expert at that time. */
export const rebookRescueSchema = z.object({
  serviceId: z.number({ message: "Choose one of the times shown." }).int("Choose one of the times shown.").positive("Choose one of the times shown."),
  startAt: z.string({ message: "Choose one of the times shown." }).regex(INSTANT, "Choose one of the times shown."),
});
export type RebookRescueBody = z.infer<typeof rebookRescueSchema>;
