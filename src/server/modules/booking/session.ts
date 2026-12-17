import {
  checkServerKey, conflict, count, DAY, EARLY_MIN, findBooking, forbidden, invalid, iso, isParty, LATE_MIN, length, lockParty, MINUTE, missing,
  num, RATE_WINDOW_DAYS, setting, text, trim, type Body, type Booking, type Tx,
} from "./core";
import { requestRefund } from "./money";
import { notify } from "./notify";

// The call and what follows it: GCODE_MEETING_API, GCODE_EXTEND_API and GCODE_FEEDBACK_API.

const STEP_MIN = 15;
const MAX_EXTEND_MIN = 30;
const REPORT_GRACE_MIN = 10;

const provider = async (db: Tx) => ((await setting(db, "MEETING_PROVIDER"))?.toUpperCase() === "ZOHO" ? "ZOHO" : "LOCAL");

async function bySlug(db: Tx, slug: string): Promise<number> {
  const row = await db.queryOne<{ id: number }>("SELECT id FROM gcode_bookings WHERE call_slug = :slug", { slug: slug.toLowerCase() });
  if (!row) throw missing();
  return row.id;
}

export async function join(db: Tx, slug: string, viewer: string) {
  if (!/^[a-z0-9-]{8,20}$/.test(slug)) throw missing("Not found");
  const b = await lockParty(db, await bySlug(db, slug), viewer);
  if (b.status !== "SCHEDULED" && b.status !== "COMPLETED") throw conflict("This session is not confirmed");
  const opens = new Date(b.start_at.getTime() - EARLY_MIN * MINUTE);
  const closes = new Date(b.end_at.getTime() + LATE_MIN * MINUTE);
  const now = Date.now();
  const state = b.status === "COMPLETED" || now > closes.getTime() ? "ENDED" : now < opens.getTime() ? "EARLY" : "OPEN";
  const other = await db.queryOne<{ full_name: string }>("SELECT full_name FROM gcode_users WHERE user_id = :userId::numeric", {
    userId: b.expert_id === viewer ? b.requester_id : b.expert_id,
  });
  const mode = await provider(db);
  const o: Record<string, unknown> = {
    bookingId: b.id,
    slug: b.call_slug,
    role: b.expert_id === viewer ? "expert" : "requester",
    state,
    serviceTitle: b.service_title,
    otherName: other?.full_name,
    startAt: iso(b.start_at),
    endAt: iso(b.end_at),
    opensAt: iso(opens),
    closesAt: iso(closes),
    provider: mode,
    settled: b.status === "COMPLETED",
  };
  if (state !== "OPEN") return o;
  await db.execute(
    `INSERT INTO gcode_booking_joins (booking_id, user_id) VALUES (:id, :userId::numeric)
     ON CONFLICT (booking_id, user_id) DO UPDATE SET last_at = now(), joins = gcode_booking_joins.joins + 1`,
    { id: b.id, userId: viewer },
  );
  if (b.meeting_room === null && mode === "LOCAL") {
    b.meeting_provider = "LOCAL";
    b.meeting_room = `local-${b.id}`;
    b.meeting_url = `/call/${b.call_slug}/room`;
    await db.execute("UPDATE gcode_bookings SET meeting_provider = 'LOCAL', meeting_room = :room, meeting_url = :url, updated_at = now() WHERE id = :id", {
      room: b.meeting_room,
      url: b.meeting_url,
      id: b.id,
    });
  }
  o.roomReady = b.meeting_room !== null;
  o.needsRoom = b.meeting_room === null;
  if (b.meeting_room !== null) {
    o.room = b.meeting_room;
    if (b.meeting_provider === "LOCAL") o.url = b.meeting_url;
  }
  return o;
}

export async function setRoom(db: Tx, serverKey: string | undefined, bookingId: number, body: Body) {
  checkServerKey("MEETING_SERVER_KEY", serverKey);
  const name = text(body, "provider");
  const room = text(body, "room");
  const url = text(body, "url");
  if ((name !== null && name !== "ZOHO" && name !== "LOCAL") || room === null || room.length > 200 || (url?.length ?? 0) > 500) {
    throw invalid("Invalid room");
  }
  await db.execute(
    `UPDATE gcode_bookings SET meeting_provider = :name, meeting_room = :room, meeting_url = :url, updated_at = now()
      WHERE id = :id AND status = 'SCHEDULED' AND meeting_room IS NULL`,
    { name, room, url, id: bookingId },
  );
  return { ok: true };
}

/** A time from the video vendor's report, or null when it cannot be read. */
function reportTime(value: string | null): Date | null {
  return value !== null && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z$/.test(value) && !Number.isNaN(Date.parse(value)) ? new Date(value) : null;
}

export async function reportAttendance(db: Tx, serverKey: string | undefined, bookingId: number, body: () => Body) {
  checkServerKey("MEETING_SERVER_KEY", serverKey);
  const b = await findBooking(db, bookingId);
  if (!b) throw missing();
  if (b.status !== "SCHEDULED") return { ok: true };
  if (Date.now() < b.end_at.getTime()) throw conflict("The session has not ended yet");
  const report = body();
  for (const role of ["expert", "requester"] as const) {
    const p = typeof report[role] === "object" && report[role] !== null ? (report[role] as Body) : null;
    const seconds = p ? num(p, "seconds") : 0;
    if (seconds === null || seconds < 0 || seconds > 86_400) throw invalid("Invalid seconds");
    await db.execute(
      `INSERT INTO gcode_booking_attendance (booking_id, role, source, seconds, first_at, last_at) VALUES (:id, :role, 'VIDEO', :seconds, :first, :last)
       ON CONFLICT (booking_id, role, source) DO UPDATE SET seconds = excluded.seconds, first_at = excluded.first_at, last_at = excluded.last_at, reported_at = now()`,
      {
        id: b.id,
        role: role.toUpperCase(),
        seconds,
        first: p ? reportTime(text(p, "firstAt")) : null,
        last: p ? reportTime(text(p, "lastAt")) : null,
      },
    );
  }
  return { ok: true };
}

export async function pendingAttendance(db: Tx, serverKey: string | undefined) {
  checkServerKey("MEETING_SERVER_KEY", serverKey);
  const { rows } = await db.query<{ id: number; meeting_room: string }>(
    `SELECT b.id, b.meeting_room FROM gcode_bookings b
      WHERE b.status = 'SCHEDULED' AND b.meeting_provider = 'ZOHO' AND b.meeting_room IS NOT NULL AND b.end_at <= now()
        AND NOT EXISTS (SELECT 1 FROM gcode_booking_attendance a WHERE a.booking_id = b.id AND a.source = 'VIDEO')
      ORDER BY b.end_at LIMIT 50`,
  );
  return rows.map((r) => ({ bookingId: r.id, room: r.meeting_room }));
}

/** Another session of this expert, with this service's buffer, is in the way. */
async function blocked(db: Tx, b: Booking, newEnd: Date): Promise<boolean> {
  const buffer = await count(db, "SELECT COALESCE(max(buffer_min), 0) AS n FROM gcode_services WHERE id = :id::bigint", { id: b.service_id ?? 0 });
  return (
    (await count(
      db,
      `SELECT COUNT(*) AS n FROM gcode_bookings
        WHERE expert_id = :expert::numeric AND id <> :id AND status IN ('PENDING', 'SCHEDULED') AND end_at > :end AND start_at < :limit`,
      { expert: b.expert_id, id: b.id, end: b.end_at, limit: new Date(newEnd.getTime() + buffer * MINUTE) },
    )) > 0
  );
}

const later = (b: Booking) => new Date(b.end_at.getTime() + STEP_MIN * MINUTE);

async function canExtend(db: Tx, b: Booking, userId: string): Promise<boolean> {
  return (
    b.expert_id === userId &&
    b.status === "SCHEDULED" &&
    Date.now() >= b.start_at.getTime() - EARLY_MIN * MINUTE &&
    Date.now() < b.end_at.getTime() &&
    b.extended_min + STEP_MIN <= MAX_EXTEND_MIN &&
    !(await blocked(db, b, later(b)))
  );
}

export async function extend(db: Tx, bookingId: number, userId: string) {
  const b = await lockParty(db, bookingId, userId);
  if (b.expert_id !== userId) throw forbidden("Only the expert can extend a session");
  if (b.status !== "SCHEDULED") throw conflict("Only a confirmed session can be extended");
  if (Date.now() < b.start_at.getTime() - EARLY_MIN * MINUTE) throw conflict("The session has not started yet");
  if (Date.now() >= b.end_at.getTime()) throw conflict("The session time is already over");
  if (b.extended_min + STEP_MIN > MAX_EXTEND_MIN) throw conflict(`A session can be extended by ${MAX_EXTEND_MIN} minutes at most`);
  if (await blocked(db, b, later(b))) throw conflict("You have another session right after this one, so it cannot be extended");
  b.end_at = later(b);
  b.extended_min += STEP_MIN;
  await db.execute("UPDATE gcode_bookings SET end_at = :end, extended_min = :extended, updated_at = now() WHERE id = :id", {
    end: b.end_at,
    extended: b.extended_min,
    id: b.id,
  });
  return { endAt: iso(b.end_at), extendedMin: b.extended_min, canExtend: await canExtend(db, b, userId) };
}

export async function clock(db: Tx, slug: string, userId: string) {
  const b = await findBooking(db, await bySlug(db, slug));
  if (!b || !isParty(b, userId)) throw missing();
  return { endAt: iso(b.end_at), extendedMin: b.extended_min, canExtend: await canExtend(db, b, userId) };
}

export async function rate(db: Tx, bookingId: number, userId: string, body: Body) {
  const stars = num(body, "stars");
  const comment = trim(text(body, "comment"));
  const b = await lockParty(db, bookingId, userId);
  if (b.status !== "COMPLETED") throw conflict("You can rate a session once it is completed");
  if (b.outcome === "BOTH_NO_SHOW") throw conflict("Nobody joined this session, so there is nothing to rate");
  if ((b.outcome === "EXPERT_NO_SHOW" && userId === b.expert_id) || (b.outcome === "REQUESTER_NO_SHOW" && userId === b.requester_id)) {
    throw conflict("You did not join this session, so you cannot rate it");
  }
  if (b.completed_at && b.completed_at.getTime() < Date.now() - RATE_WINDOW_DAYS * DAY) throw conflict("The time to rate this session has passed");
  if (stars === null || !Number.isInteger(stars) || stars < 1 || stars > 5) throw invalid("Choose 1 to 5 stars");
  if (length(comment) > 500) throw invalid("The comment can be up to 500 characters");
  const row = await db.queryOne<{ created_at: Date }>(
    `INSERT INTO gcode_ratings (booking_id, rater_id, ratee_id, stars, comment_text) VALUES (:id, :rater::numeric, :ratee::numeric, :stars, :comment)
     ON CONFLICT DO NOTHING RETURNING created_at`,
    { id: b.id, rater: userId, ratee: userId === b.requester_id ? b.expert_id : b.requester_id, stars, comment },
  );
  if (!row) throw conflict("You have already rated this session");
  return { stars, comment, createdAt: iso(row.created_at) };
}

export async function report(db: Tx, bookingId: number, userId: string, body: Body) {
  const type = text(body, "type")?.trim().toUpperCase() ?? null;
  const note = trim(text(body, "note"));
  const b = await lockParty(db, bookingId, userId);
  if (type === null || !["NO_SHOW", "DROPPED_CALL", "NOT_AS_DESCRIBED", "OTHER"].includes(type)) throw invalid("Choose what went wrong");
  if (length(note) > 1000) throw invalid("The note can be up to 1000 characters");
  if (type === "OTHER" && length(note) < 5) throw invalid("Please say what happened (at least 5 characters)");
  if (b.status === "SCHEDULED") {
    if (Date.now() < b.start_at.getTime() + REPORT_GRACE_MIN * MINUTE) {
      throw conflict(`You can report a problem ${REPORT_GRACE_MIN} minutes after the session starts`);
    }
  } else if (b.status === "COMPLETED") {
    if (b.completed_at && b.completed_at.getTime() < Date.now() - RATE_WINDOW_DAYS * DAY) {
      throw conflict("The time to report a problem with this session has passed");
    }
  } else throw conflict("Only a session that has started or finished can be reported");
  const row = await db.queryOne<{ id: number; created_at: Date }>(
    "INSERT INTO gcode_reports (booking_id, reporter_id, type, note) VALUES (:id, :userId::numeric, :type, :note) ON CONFLICT DO NOTHING RETURNING id, created_at",
    { id: b.id, userId, type, note },
  );
  if (!row) throw conflict("You have already reported this session");
  await notify(db, b.id, userId === b.requester_id ? "REPORT_RECEIVED_REQUESTER" : "REPORT_RECEIVED_EXPERT");
  return { id: row.id, type, status: "OPEN", createdAt: iso(row.created_at) };
}

/** The team's decision on a report. No route calls this yet: it is for the admin portal. */
export async function resolveReport(db: Tx, reportId: number, decision: string, note: string) {
  const verdict = decision.trim().toUpperCase();
  if (verdict !== "REFUNDED" && verdict !== "REJECTED") throw invalid("Decide REFUNDED or REJECTED");
  const words = trim(note);
  if (length(words) < 5) throw invalid("Write a note the person will read (at least 5 characters)");
  const r = await db.queryOne<{ id: number; booking_id: number; status: string; reporter: string }>(
    "SELECT id, booking_id, status, reporter_id::text AS reporter FROM gcode_reports WHERE id = :id FOR UPDATE",
    { id: reportId },
  );
  if (!r) throw missing("Report not found");
  if (r.status !== "OPEN") throw conflict("This report was already decided");
  const b = (await findBooking(db, r.booking_id))!;
  if (verdict === "REFUNDED" && (await count(db, "SELECT COUNT(*) AS n FROM gcode_booking_payments WHERE booking_id = :id AND status = 'PAID'", { id: b.id }))) {
    if (await count(db, "SELECT COUNT(*) AS n FROM gcode_ledger WHERE booking_id = :id AND type = 'RELEASED'", { id: b.id })) {
      throw conflict("The money was already released to the expert, so it cannot be refunded here. Settle it by hand.");
    }
    await requestRefund(db, b.id, "REPORT");
  }
  await db.execute("UPDATE gcode_reports SET status = :verdict, resolution_note = :note, resolved_at = now() WHERE id = :id", {
    verdict,
    note: [...words!].slice(0, 1000).join(""),
    id: r.id,
  });
  await notify(db, b.id, r.reporter === b.requester_id ? "REPORT_RESOLVED_REQUESTER" : "REPORT_RESOLVED_EXPERT");
}
