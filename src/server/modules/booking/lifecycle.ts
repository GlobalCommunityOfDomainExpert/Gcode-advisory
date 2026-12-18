import { randomInt } from "node:crypto";
import { within } from "../../db/transaction";
import { isBookable, slotsForDay, todayIst } from "../slots/slots.rules";
import { createSlotsRepository } from "../slots/slots.repository";
import {
  ANSWER_HOURS, conflict, count, FEE_PCT, findBooking, forbidden, HOUR, invalid, isParty, length, lockExpert, lockParty, MINUTE, missing,
  num, parseStart, PAY_MINUTES, text, trim, type Body, type Tx,
} from "./core";
import { requestRefund } from "./money";
import { notify } from "./notify";
import { openRescue } from "./rescue";
import { getBooking } from "./view";

// GCODE_BOOKING_API (ask, accept, decline, cancel) and GCODE_POLICY_API (what a cancellation gives back).

/** An unpaid booking past its 15 minutes gives its time back. */
export async function expireStale(db: Tx, expertId: string | null = null): Promise<void> {
  const whose = expertId === null ? "" : " AND expert_id = :expert::numeric";
  const binds: Record<string, string> = expertId === null ? {} : { expert: expertId };
  await db.execute(
    `UPDATE gcode_booking_payments SET status = 'EXPIRED', updated_at = now()
      WHERE status = 'CREATED' AND booking_id IN (SELECT id FROM gcode_bookings WHERE status = 'PENDING_PAYMENT' AND expires_at <= now()${whose})`,
    binds,
  );
  await db.execute(
    `UPDATE gcode_bookings SET status = 'ABANDONED', cancelled_by = 'SYSTEM', reason = 'PAYMENT_TIMEOUT', updated_at = now()
      WHERE status = 'PENDING_PAYMENT' AND expires_at <= now()${whose}`,
    binds,
  );
}

export async function createBooking(db: Tx, requesterId: string, read: () => Body) {
  let serviceId: number | null;
  let start: Date | null;
  let note: string | null;
  try {
    const body = read();
    serviceId = num(body, "serviceId");
    start = parseStart(text(body, "startAt"));
    note = trim(text(body, "note"));
  } catch {
    throw invalid("Send serviceId, startAt (ISO time) and note");
  }
  if (note === null || length(note) < 10) throw invalid("Write at least 10 characters to the expert");
  if (length(note) > 1000) throw invalid("The message is too long (1000 characters at most)");
  if (!start) throw invalid("Choose a time");

  const s =
    serviceId === null || !Number.isSafeInteger(serviceId)
      ? null
      : await db.queryOne<{ id: number; user_id: string; duration_min: number; rate_minor: number | null; type_name: string | null }>(
          `SELECT sv.id, sv.user_id::text AS user_id, sv.duration_min, sv.rate_minor, t.name AS type_name
             FROM gcode_services sv LEFT JOIN gcode_service_types t ON t.id = sv.service_type_id WHERE sv.id = :id`,
          { id: serviceId },
        );
  if (!s) throw missing("Service not found");
  if (s.user_id === requesterId) throw invalid("You cannot book your own session");
  await lockExpert(db, s.user_id);
  await expireStale(db, s.user_id);

  const expert = (await createSlotsRepository(within(db)).schedules([s.user_id])).get(s.user_id)!;
  if (!isBookable(expert)) throw conflict("This expert is not taking bookings right now");
  const rate = s.rate_minor ?? 0;
  if (rate > 0 && !expert.canTakePaid) throw conflict("Paid sessions are not available yet");
  const taken = "That time is no longer available";
  const calendar = expert.services.find((x) => x.id === s.id);
  if (!calendar || !slotsForDay(expert, calendar, todayIst(start.getTime()), Date.now()).includes(start.getTime())) throw conflict(taken);

  const paid = rate > 0;
  const now = Date.now();
  const expires = new Date(paid ? now + PAY_MINUTES * MINUTE : Math.min(now + ANSWER_HOURS * HOUR, start.getTime()));
  const row = await db.queryOne<{ id: number }>(
    `INSERT INTO gcode_bookings (requester_id, expert_id, service_id, service_title, duration_min, price_minor, fee_pct, start_at, end_at, status, note, expires_at)
     VALUES (:requester::numeric, :expert::numeric, :serviceId, :title, :duration, :price, ${FEE_PCT}, :start, :end, :status, :note, :expires)
     ON CONFLICT DO NOTHING RETURNING id`,
    {
      requester: requesterId,
      expert: s.user_id,
      serviceId: s.id,
      title: s.type_name ?? "Session",
      duration: s.duration_min,
      price: rate,
      start,
      end: new Date(start.getTime() + s.duration_min * MINUTE),
      status: paid ? "PENDING_PAYMENT" : "PENDING",
      note,
      expires,
    },
  );
  if (!row) throw conflict(taken);
  // a paid booking is announced once it is paid
  if (!paid) {
    await notify(db, row.id, "REQUEST_SENT");
    await notify(db, row.id, "NEW_REQUEST");
  }
  return getBooking(db, row.id, requesterId);
}

/** The reason must be one of the list for this action and person; some need a few words. */
export async function checkReason(db: Tx, action: "DECLINE" | "CANCEL" | "RESCHEDULE", actor: "REQUESTER" | "EXPERT", code: string | null, note: string | null) {
  const row =
    code === null
      ? null
      : await db.queryOne<{ needs_note: string }>("SELECT needs_note FROM gcode_booking_reasons WHERE code = :code AND action = :action AND actor = :actor", {
          code,
          action,
          actor,
        });
  if (!row) throw invalid("Choose a reason");
  if (row.needs_note === "Y" && length(trim(note)) < 5) throw invalid("Add a short note (at least 5 characters)");
  if (length(note) > 500) throw invalid("The note is too long (500 characters at most)");
}

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

async function newCallSlug(db: Tx): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const pick = (n: number) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    const slug = `${pick(3)}-${pick(4)}-${pick(3)}`;
    if (!(await count(db, "SELECT COUNT(*) AS n FROM gcode_bookings WHERE call_slug = :slug", { slug }))) return slug;
  }
  throw new Error("Could not make a call link");
}

export async function accept(db: Tx, bookingId: number, viewer: string) {
  const b = await lockParty(db, bookingId, viewer);
  if (b.expert_id !== viewer) throw forbidden("Only the expert can accept a request");
  if (b.status !== "PENDING") throw conflict("This request can no longer be accepted");
  if (b.expires_at && b.expires_at.getTime() <= Date.now()) throw conflict("This request has expired");
  if (b.start_at.getTime() <= Date.now()) throw conflict("The session time has already passed");
  const slug = b.call_slug ?? (await newCallSlug(db));
  await db.execute("UPDATE gcode_bookings SET status = 'SCHEDULED', expires_at = NULL, call_slug = :slug, accepted_at = now(), updated_at = now() WHERE id = :id", {
    slug,
    id: b.id,
  });
  await db.execute(
    "UPDATE gcode_booking_reschedules SET status = 'EXPIRED', responded_at = now() WHERE booking_id = :id AND status = 'PROPOSED' AND proposed_by = :expert::numeric",
    { id: b.id, expert: b.expert_id },
  );
  await notify(db, b.id, "ACCEPTED");
  await notify(db, b.id, "ACCEPTED_EXPERT");
  return getBooking(db, b.id, viewer);
}

const expireProposals = (db: Tx, id: number) =>
  db.execute("UPDATE gcode_booking_reschedules SET status = 'EXPIRED', responded_at = now() WHERE booking_id = :id AND status = 'PROPOSED'", { id });

export async function decline(db: Tx, bookingId: number, viewer: string, body: Body) {
  const b = await lockParty(db, bookingId, viewer);
  const reason = text(body, "reason");
  const note = trim(text(body, "note"));
  if (b.expert_id !== viewer) throw forbidden("Only the expert can decline a request");
  if (b.status !== "PENDING") throw conflict("This request can no longer be declined");
  if ((b.expires_at && b.expires_at.getTime() <= Date.now()) || b.start_at.getTime() <= Date.now()) throw conflict("This request has expired");
  await checkReason(db, "DECLINE", "EXPERT", reason, note);
  await db.execute(
    "UPDATE gcode_bookings SET status = 'DECLINED', cancelled_by = 'EXPERT', reason = :reason, reason_note = :note, expires_at = NULL, updated_at = now() WHERE id = :id",
    { reason, note, id: b.id },
  );
  await expireProposals(db, b.id);
  if ((await openRescue(db, b.id, "DECLINED")) === null) await requestRefund(db, b.id, "DECLINED");
  await notify(db, b.id, "DECLINED");
  return getBooking(db, b.id, viewer);
}

/** What cancelling would give back now, under the rules in force when the booking was made. Money is in paise. */
export async function cancelSplit(db: Tx, bookingId: number, by: "REQUESTER" | "EXPERT") {
  const b = await findBooking(db, bookingId);
  if (!b) throw missing();
  const seconds = Math.floor(b.start_at.getTime() / 1000) - Math.floor(Date.now() / 1000);
  const hoursBefore = Math.max(0, seconds / 3600);
  const paidRow = await db.queryOne<{ amount_minor: number }>("SELECT amount_minor FROM gcode_booking_payments WHERE booking_id = :id AND status = 'PAID'", { id: b.id });
  const paid = paidRow?.amount_minor ?? 0;

  let rule: { id: number | null; refund_pct: number; provider_pct: number; note: string | null };
  if (b.status === "PENDING") {
    rule = { id: null, refund_pct: 100, provider_pct: 0, note: "The expert has not answered yet: you are refunded in full" };
  } else {
    rule = (await db.queryOne<typeof rule>(
      `SELECT id, refund_pct, provider_pct, note FROM gcode_policy_rules
        WHERE kind = 'CANCEL' AND active = 'Y' AND purpose IN ('ALL', 'ADVISORY') AND (actor IS NULL OR actor = :by) AND valid_from <= :asOf
          AND (min_hours IS NULL OR :hours::numeric >= min_hours) AND (max_hours IS NULL OR :hours::numeric < max_hours)
        ORDER BY CASE WHEN actor IS NOT NULL THEN 0 ELSE 1 END, CASE WHEN purpose = 'ADVISORY' THEN 0 ELSE 1 END, valid_from DESC, id DESC
        LIMIT 1`,
      { by, asOf: b.created_at, hours: hoursBefore },
    )) ?? { id: null, refund_pct: 100, provider_pct: 0, note: "A cancelled session is refunded in full" };
  }
  const refund = Math.round((paid * rule.refund_pct) / 100);
  const kept = paid - refund;
  const gross = Math.round((kept * rule.provider_pct) / 100);
  const expert = gross - Math.round((gross * b.fee_pct) / 100);
  return { ruleId: rule.id, hoursBefore, paid, refund, kept, expert, fee: kept - expert, providerPct: rule.provider_pct, note: rule.note };
}

export async function quoteCancel(db: Tx, bookingId: number, viewer: string) {
  const b = await findBooking(db, bookingId);
  if (!b || !isParty(b, viewer)) throw missing();
  if (!["PENDING", "SCHEDULED"].includes(b.status) || b.start_at.getTime() <= Date.now()) throw conflict("This booking can no longer be cancelled");
  const by = b.expert_id === viewer ? "EXPERT" : "REQUESTER";
  const q = await cancelSplit(db, b.id, by);
  return {
    by,
    paidMinor: q.paid,
    refundMinor: q.refund,
    keptMinor: q.kept,
    refundPct: q.paid === 0 ? 100 : Math.round((q.refund * 100) / q.paid),
    hoursBefore: Math.round(q.hoursBefore * 10) / 10,
    note: q.note,
  };
}

export async function cancel(db: Tx, bookingId: number, viewer: string, body: Body) {
  const b = await lockParty(db, bookingId, viewer);
  const reason = text(body, "reason");
  const note = trim(text(body, "note"));
  if (!["PENDING", "SCHEDULED"].includes(b.status)) throw conflict("This booking can no longer be cancelled");
  if (b.start_at.getTime() <= Date.now()) throw conflict("The session has already started");
  const by = b.expert_id === viewer ? "EXPERT" : "REQUESTER";
  await checkReason(db, "CANCEL", by, reason, note);
  const q = await cancelSplit(db, b.id, by);
  await db.execute(
    `UPDATE gcode_bookings SET status = 'CANCELLED', cancelled_by = :by, reason = :reason, reason_note = :note, expires_at = NULL, updated_at = now(),
            cancel_rule_id = :ruleId, cancel_kept_minor = :kept, cancel_provider_pct = :pct
      WHERE id = :id`,
    { by, reason, note, ruleId: q.ruleId, kept: q.kept > 0 ? q.kept : null, pct: q.kept > 0 ? q.providerPct : null, id: b.id },
  );
  await expireProposals(db, b.id);
  // the booker chooses first: the refund waits for the answer, or the end of the window
  const rescued = by === "EXPERT" && (await openRescue(db, b.id, "EXPERT_CANCELLED")) !== null;
  if (!rescued && q.refund > 0) await requestRefund(db, b.id, "CANCELLED", q.refund);
  await notify(db, b.id, by === "EXPERT" ? "CANCELLED_BY_EXPERT" : "CANCELLED_BY_REQUESTER");
  return getBooking(db, b.id, viewer);
}
