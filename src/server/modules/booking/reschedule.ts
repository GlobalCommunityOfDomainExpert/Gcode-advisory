import { within } from "../../db/transaction";
import { slotsForDay, todayIst } from "../slots/slots.rules";
import { createSlotsRepository } from "../slots/slots.repository";
import { conflict, forbidden, invalid, lockExpert, lockParty, MINUTE, parseStart, text, trim, type Body, type Booking, type Tx } from "./core";
import { accept as acceptRequest, checkReason } from "./lifecycle";
import { notify } from "./notify";
import { getBooking } from "./view";

// GCODE_RESCHEDULE_API: either side suggests a new time; nothing moves until the other one accepts.

const MIN_NOTICE_MIN = 60;

async function slotIsFree(db: Tx, b: Booking, start: Date): Promise<boolean> {
  const expert = (await createSlotsRepository(within(db)).schedules([b.expert_id])).get(b.expert_id)!;
  const service = expert.services.find((s) => s.id === b.service_id);
  return !!service && slotsForDay(expert, service, todayIst(start.getTime()), Date.now()).includes(start.getTime());
}

interface Proposal {
  id: number;
  proposed_by: string;
  proposed_start: Date;
  proposed_end: Date;
}

async function openProposal(db: Tx, bookingId: number): Promise<Proposal> {
  const m = await db.queryOne<Proposal & Record<string, unknown>>(
    `SELECT id, proposed_by::text AS proposed_by, proposed_start, proposed_end FROM gcode_booking_reschedules
      WHERE booking_id = :id AND status = 'PROPOSED' FOR UPDATE`,
    { id: bookingId },
  );
  if (!m) throw conflict("There is no new time waiting for an answer");
  return m;
}

const close = (db: Tx, id: number, status: "ACCEPTED" | "DECLINED" | "WITHDRAWN") =>
  db.execute("UPDATE gcode_booking_reschedules SET status = :status, responded_at = now() WHERE id = :id", { status, id });

export async function propose(db: Tx, bookingId: number, userId: string, read: () => Body) {
  let start: Date | null;
  let reason: string | null;
  let note: string | null;
  try {
    const body = read();
    start = parseStart(text(body, "startAt"));
    reason = text(body, "reason");
    note = trim(text(body, "note"));
  } catch {
    throw invalid("Send startAt (ISO time), reason and an optional note");
  }
  const b = await lockParty(db, bookingId, userId);
  if (b.status === "PENDING") {
    if (b.expires_at && b.expires_at.getTime() <= Date.now()) throw conflict("This request has expired");
  } else if (b.status !== "SCHEDULED") {
    throw conflict("Only a confirmed session can be moved");
  }
  if (b.start_at.getTime() <= Date.now() + MIN_NOTICE_MIN * MINUTE) {
    throw conflict("It is too late to change the time of this session. You can still cancel it.");
  }
  if (b.service_id === null) throw conflict("This service is no longer offered, so the session cannot be moved");
  if (start?.getTime() === b.start_at.getTime()) throw invalid("Choose a different time");
  await checkReason(db, "RESCHEDULE", b.expert_id === userId ? "EXPERT" : "REQUESTER", reason, note);
  await lockExpert(db, b.expert_id);
  if (!start || !(await slotIsFree(db, b, start))) throw conflict("That time is no longer available");
  const row = await db.queryOne<{ id: number }>(
    `INSERT INTO gcode_booking_reschedules (booking_id, proposed_by, original_start, proposed_start, proposed_end, reason, reason_note)
     VALUES (:id, :userId::numeric, :original, :start, :end, :reason, :note) ON CONFLICT DO NOTHING RETURNING id`,
    { id: b.id, userId, original: b.start_at, start, end: new Date(start.getTime() + b.duration_min * MINUTE), reason, note },
  );
  if (!row) throw conflict("A new time is already waiting for an answer for this session");
  await notify(db, b.id, "RESCHEDULE_PROPOSED", row.id);
  return getBooking(db, b.id, userId);
}

export async function accept(db: Tx, bookingId: number, userId: string) {
  const b = await lockParty(db, bookingId, userId);
  const m = await openProposal(db, b.id);
  if (m.proposed_by === userId) throw forbidden("You suggested this time: the other person has to answer");
  if (b.status === "PENDING") {
    if (b.expires_at && b.expires_at.getTime() <= Date.now()) throw conflict("This session can no longer be moved");
  } else if (b.status !== "SCHEDULED") {
    throw conflict("This session can no longer be moved");
  }
  if (b.start_at.getTime() <= Date.now() || m.proposed_start.getTime() <= Date.now()) throw conflict("This suggestion has expired");
  await lockExpert(db, b.expert_id);
  const taken = "That time has just been taken. Ask for another one, or keep the original time.";
  if (!(await slotIsFree(db, b, m.proposed_start))) throw conflict(taken);
  try {
    // a room made for the old time is not reused
    await db.execute(
      `UPDATE gcode_bookings SET start_at = :start, end_at = :end, meeting_provider = NULL, meeting_room = NULL, meeting_url = NULL, updated_at = now()
        WHERE id = :id`,
      { start: m.proposed_start, end: m.proposed_end, id: b.id },
    );
  } catch (err) {
    if ((err as { code?: string }).code === "UNIQUE_VIOLATION") throw conflict(taken);
    throw err;
  }
  await close(db, m.id, "ACCEPTED");
  await db.execute("DELETE FROM gcode_notifications WHERE booking_id = :id AND type LIKE 'REMINDER\\_%'", { id: b.id });
  await notify(db, b.id, "RESCHEDULE_ACCEPTED", m.id);
  if (b.status === "PENDING") await acceptRequest(db, b.id, b.expert_id);
  return getBooking(db, b.id, userId);
}

export async function decline(db: Tx, bookingId: number, userId: string) {
  const b = await lockParty(db, bookingId, userId);
  const m = await openProposal(db, b.id);
  if (m.proposed_by === userId) throw forbidden("You suggested this time: use withdraw to take it back");
  await close(db, m.id, "DECLINED");
  await notify(db, b.id, "RESCHEDULE_DECLINED", m.id);
  return getBooking(db, b.id, userId);
}

export async function withdraw(db: Tx, bookingId: number, userId: string) {
  const b = await lockParty(db, bookingId, userId);
  const m = await openProposal(db, b.id);
  if (m.proposed_by !== userId) throw forbidden("Only the person who suggested a new time can withdraw it");
  await close(db, m.id, "WITHDRAWN");
  await notify(db, b.id, "RESCHEDULE_WITHDRAWN", m.id);
  return getBooking(db, b.id, userId);
}
