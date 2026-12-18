import { within } from "../../db/transaction";
import { slotsForDay, todayIst, addDays, isBookable, isoSeconds } from "../slots/slots.rules";
import { createSlotsRepository } from "../slots/slots.repository";
import type { ExpertSchedule, ScheduledService } from "../slots/slots.schemas";
import {
  conflict, count, findBooking, invalid, iso, lockExpert, MINUTE, missing, num, parseStart, text, HOUR,
  type Body, type Booking, type Tx,
} from "./core";
import { requestRefund } from "./money";
import { notify } from "./notify";
import { getBooking } from "./view";

// GCODE_RESCUE_API: a paid request that fell through can be moved to another time or expert before it is refunded.

const LEAD_MIN = 60; // an offered time is at least this far away
const SEARCH_DAYS = 7;
const PER_EXPERT = 3;
const MAX_EXPERTS = 3;
const ANSWER_HOURS = 6; // the (new) expert's time to answer a rescued request

interface Service {
  id: number;
  user_id: string;
  service_type_id: number | null;
  duration_min: number;
  rate_minor: number | null;
}

const SERVICE = "SELECT id, user_id::text AS user_id, service_type_id, duration_min, rate_minor FROM gcode_services WHERE id = :id";
const findService = (db: Tx, id: number) => db.queryOne<Service & Record<string, unknown>>(SERVICE, { id });

/** Schedules of the experts asked about, read once. */
function calendar(db: Tx) {
  const repo = createSlotsRepository(within(db));
  const seen = new Map<string, ExpertSchedule>();
  const load = async (userId: string) => {
    let e = seen.get(userId);
    if (!e) {
      e = (await repo.schedules([userId])).get(userId)!;
      seen.set(userId, e);
    }
    return e;
  };
  const service = async (userId: string, serviceId: number): Promise<[ExpertSchedule, ScheduledService | undefined]> => {
    const e = await load(userId);
    return [e, e.services.find((s) => s.id === serviceId)];
  };
  return {
    async bookable(userId: string) {
      return isBookable(await load(userId));
    },
    async slotsOn(userId: string, serviceId: number, day: string): Promise<number[]> {
      const [e, s] = await service(userId, serviceId);
      return s ? slotsForDay(e, s, day, Date.now()) : [];
    },
    /** The next few open times, at least an hour away. */
    async next(userId: string, serviceId: number, howMany: number): Promise<string[]> {
      const [e, s] = await service(userId, serviceId);
      const out: string[] = [];
      if (!s) return out;
      const at = Date.now();
      const earliest = at + LEAD_MIN * MINUTE;
      for (let d = 0; d <= SEARCH_DAYS; d++) {
        for (const slot of slotsForDay(e, s, addDays(todayIst(at), d), at)) {
          if (slot < earliest) continue;
          out.push(isoSeconds(slot));
          if (out.length >= howMany) return out;
        }
      }
      return out;
    },
  };
}

async function typeOf(db: Tx, serviceId: number | null): Promise<number | null> {
  return serviceId === null ? null : ((await findService(db, serviceId))?.service_type_id ?? null);
}

/** The same price, at least as long, the same kind of session, someone else than the booker. */
async function fits(db: Tx, cal: ReturnType<typeof calendar>, b: Booking, s: Service): Promise<boolean> {
  const type = await typeOf(db, b.service_id);
  return (
    s.user_id !== b.requester_id &&
    s.rate_minor === b.price_minor &&
    s.duration_min >= b.duration_min &&
    (type === null || s.service_type_id === type) &&
    (await cal.bookable(s.user_id))
  );
}

async function windowHours(db: Tx, hoursBefore: number): Promise<number> {
  const row = await db.queryOne<{ window_hours: number }>(
    `SELECT window_hours FROM gcode_policy_rules
      WHERE kind = 'RESCUE' AND active = 'Y' AND purpose IN ('ALL', 'ADVISORY') AND valid_from <= now()
        AND (min_hours IS NULL OR :hours::numeric >= min_hours) AND (max_hours IS NULL OR :hours::numeric < max_hours)
      ORDER BY CASE WHEN purpose = 'ADVISORY' THEN 0 ELSE 1 END, valid_from DESC, id DESC LIMIT 1`,
    { hours: hoursBefore },
  );
  return row?.window_hours ?? 24;
}

/** Opens the window to keep a paid session. Null when there is nothing to keep (free, too late, done before). */
export async function openRescue(db: Tx, bookingId: number, reason: "DECLINED" | "EXPERT_CANCELLED" | "NO_RESPONSE"): Promise<number | null> {
  const b = await findBooking(db, bookingId);
  if (!b || b.price_minor <= 0) return null;
  if (!(await count(db, "SELECT COUNT(*) AS n FROM gcode_booking_payments WHERE booking_id = :id AND status = 'PAID'", { id: b.id }))) return null;
  if (await count(db, "SELECT COUNT(*) AS n FROM gcode_booking_rescues WHERE booking_id = :id", { id: b.id })) return null;
  const now = Date.now();
  if (b.start_at.getTime() <= now + LEAD_MIN * MINUTE) return null;
  const hours = await windowHours(db, (b.start_at.getTime() - now) / HOUR);
  const row = await db.queryOne<{ id: number }>(
    `INSERT INTO gcode_booking_rescues (booking_id, reason, from_expert_id, from_start_at, expires_at)
     VALUES (:id, :reason, :expert::numeric, :start, now() + make_interval(secs => :secs::int)) RETURNING id`,
    { id: b.id, reason, expert: b.expert_id, start: b.start_at, secs: Math.round(hours * 3600) },
  );
  return row!.id;
}

interface Rescue {
  id: number;
  reason: string;
  from_expert_id: string;
  expires_at: Date;
}

const RESCUE = "SELECT id, reason, from_expert_id::text AS from_expert_id, expires_at FROM gcode_booking_rescues WHERE booking_id = :id AND status = 'OPEN'";

async function names(db: Tx, sql: string, binds: Record<string, string>): Promise<string[]> {
  const { rows } = await db.query<{ name: string }>(sql, binds);
  return rows.map((r) => r.name);
}

export async function options(db: Tx, bookingId: number, viewer: string) {
  const b = await findBooking(db, bookingId);
  if (!b || b.requester_id !== viewer) throw missing();
  const rs = await db.queryOne<Rescue & Record<string, unknown>>(`${RESCUE} AND expires_at > now()`, { id: b.id });
  if (!rs) throw conflict("There is nothing to choose for this booking");
  const cal = calendar(db);
  const o: Record<string, unknown> = { expiresAt: iso(rs.expires_at), priceMinor: b.price_minor, durationMin: b.duration_min };

  const same = b.service_id === null || b.reason === "DECLINE_SCOPE" ? null : await findService(db, b.service_id);
  if (same && same.user_id === rs.from_expert_id && (await fits(db, cal, b, same))) {
    const slots = await cal.next(same.user_id, same.id, PER_EXPERT * 2);
    if (slots.length) o.sameExpert = { serviceId: same.id, expertId: rs.from_expert_id, slots };
  }

  const type = await typeOf(db, b.service_id);
  const shared = (table: string, key: string) =>
    `(SELECT COUNT(*) FROM ${table} a JOIN ${table} z ON z.${key} = a.${key} WHERE a.user_id = :from::numeric AND z.user_id = sv.user_id)`;
  const { rows } = await db.query<{
    service_id: number; user_id: string; duration_min: number; full_name: string; headline: string | null;
    profile_photo_url: string | null; location: string | null; short_bio: string | null; rating_avg: number | null; rating_count: number | null;
  }>(
    // bookability is a TypeScript rule, so it is applied below rather than in the query
    `SELECT sv.id AS service_id, sv.user_id::text AS user_id, sv.duration_min, u.full_name, p.headline, u.profile_photo_url, u.location, u.short_bio,
            rt.rating_avg, rt.rating_count
       FROM gcode_services sv
       JOIN gcode_users u ON u.user_id = sv.user_id
       JOIN gcode_profiles p ON p.user_id = sv.user_id
       LEFT JOIN v_gcode_user_rating rt ON rt.user_id = sv.user_id
      WHERE sv.user_id NOT IN (:viewer::numeric, :from::numeric)
        AND sv.rate_minor = :price AND sv.duration_min >= :duration
        AND (:type::bigint IS NULL OR sv.service_type_id = :type::bigint)
      ORDER BY 2 * ${shared("gcode_expert_domains", "domain_id")} + ${shared("gcode_profile_skills", "skill_id")} DESC,
               rt.rating_avg DESC NULLS LAST, rt.rating_count DESC NULLS LAST, sv.id`,
    { viewer: b.requester_id, from: rs.from_expert_id, price: b.price_minor, duration: b.duration_min, type },
  );

  const others: unknown[] = [];
  let looked = 0;
  for (const c of rows) {
    if (!(await cal.bookable(c.user_id))) continue;
    if (++looked > 15) break;
    const slots = await cal.next(c.user_id, c.service_id, PER_EXPERT);
    if (!slots.length) continue;
    const slug = await db.queryOne<{ slug: string | null }>("SELECT gcode_public_slug(:userId::numeric) AS slug", { userId: c.user_id });
    const pair = { from: rs.from_expert_id, userId: c.user_id };
    others.push({
      serviceId: c.service_id,
      expertId: c.user_id,
      name: c.full_name,
      headline: c.headline,
      slug: slug?.slug ?? null,
      photoUrl: c.profile_photo_url,
      location: c.location,
      bio: c.short_bio,
      ratingAvg: c.rating_avg,
      ratingCount: c.rating_count ?? 0,
      durationMin: c.duration_min,
      slots,
      sharedDomains: await names(db, `SELECT dm.name FROM gcode_expert_domains a JOIN gcode_expert_domains z ON z.domain_id = a.domain_id
          JOIN gcode_domains dm ON dm.id = a.domain_id WHERE a.user_id = :from::numeric AND z.user_id = :userId::numeric ORDER BY dm.name LIMIT 3`, pair),
      sharedSkills: await names(db, `SELECT sk.name FROM gcode_profile_skills a JOIN gcode_profile_skills z ON z.skill_id = a.skill_id
          JOIN gcode_skills sk ON sk.id = a.skill_id WHERE a.user_id = :from::numeric AND z.user_id = :userId::numeric ORDER BY sk.name LIMIT 3`, pair),
      skills: await names(db, `SELECT sk.name FROM gcode_profile_skills ps JOIN gcode_skills sk ON sk.id = ps.skill_id
          WHERE ps.user_id = :userId::numeric ORDER BY sk.name LIMIT 6`, { userId: c.user_id }),
      domains: await names(db, `SELECT dm.name FROM gcode_expert_domains ed JOIN gcode_domains dm ON dm.id = ed.domain_id
          WHERE ed.user_id = :userId::numeric ORDER BY dm.sort_order LIMIT 4`, { userId: c.user_id }),
    });
    if (others.length >= MAX_EXPERTS) break;
  }
  o.others = others;
  return o;
}

export async function rebook(db: Tx, bookingId: number, viewer: string, read: () => Body) {
  let serviceId: number | null;
  let start: Date | null;
  try {
    const body = read();
    serviceId = num(body, "serviceId");
    start = parseStart(text(body, "startAt"));
  } catch {
    throw invalid("Send serviceId and startAt (ISO time)");
  }
  const b = await findBooking(db, bookingId, true);
  if (!b || b.requester_id !== viewer) throw missing();
  const rs = await db.queryOne<Rescue & Record<string, unknown>>(`${RESCUE} AND expires_at > now() FOR UPDATE`, { id: b.id });
  if (!rs) throw conflict("The time to keep this session has passed");
  if (!["DECLINED", "CANCELLED", "EXPIRED"].includes(b.status)) throw conflict("This booking is not waiting for a new choice");
  const s = serviceId === null || !Number.isSafeInteger(serviceId) ? null : await findService(db, serviceId);
  if (!s) throw missing("Service not found");
  const cal = calendar(db);
  if (!(await fits(db, cal, b, s))) throw invalid("That session is not a match for what you paid for");
  if (start && start.getTime() < Date.now() + LEAD_MIN * MINUTE) throw conflict("Choose a time at least an hour from now");
  await lockExpert(db, s.user_id);
  const taken = "That time has just been taken. Choose another.";
  // read again under the lock
  const day = start ? todayIst(start.getTime()) : null;
  if (!start || !day || !(await calendar(db).slotsOn(s.user_id, s.id, day)).includes(start.getTime())) throw conflict(taken);
  const title = await db.queryOne<{ name: string | null }>("SELECT name FROM gcode_service_types WHERE id = :id", { id: s.service_type_id });

  await db.execute(
    `DELETE FROM gcode_notifications WHERE booking_id = :id
        AND (type IN ('NEW_REQUEST', 'REQUEST_SENT', 'ACCEPTED', 'ACCEPTED_EXPERT', 'DECLINED', 'CANCELLED_BY_EXPERT', 'EXPIRED', 'EXPIRED_EXPERT')
             OR type LIKE 'REMINDER\\_%')`,
    { id: b.id },
  );
  try {
    await db.execute(
      `UPDATE gcode_bookings
          SET expert_id = :expert::numeric, service_id = :serviceId, service_title = :title, duration_min = :duration,
              start_at = :start, end_at = :end,
              status = 'PENDING', expires_at = LEAST(now() + make_interval(hours => ${ANSWER_HOURS}), :start::timestamptz),
              cancelled_by = NULL, reason = NULL, reason_note = NULL, outcome = NULL, accepted_at = NULL, completed_at = NULL,
              cancel_rule_id = NULL, cancel_kept_minor = NULL, cancel_provider_pct = NULL,
              call_slug = NULL, meeting_provider = NULL, meeting_room = NULL, meeting_url = NULL, updated_at = now()
        WHERE id = :id`,
      {
        expert: s.user_id,
        serviceId: s.id,
        title: title?.name ?? "Session",
        duration: s.duration_min,
        start,
        end: new Date(start.getTime() + s.duration_min * MINUTE),
        id: b.id,
      },
    );
  } catch (err) {
    if ((err as { code?: string }).code === "UNIQUE_VIOLATION") throw conflict(taken);
    throw err;
  }
  await db.execute(
    `UPDATE gcode_booking_rescues SET status = :status, to_expert_id = :expert::numeric, to_start_at = :start, closed_at = now(), closed_by = 'REQUESTER'
      WHERE id = :id`,
    { status: s.user_id === rs.from_expert_id ? "MOVED" : "REPLACED", expert: s.user_id, start, id: rs.id },
  );
  await notify(db, b.id, "REQUEST_SENT");
  await notify(db, b.id, "NEW_REQUEST");
  return getBooking(db, b.id, viewer);
}

const refundReason = (reason: string) => (reason === "DECLINED" ? "DECLINED" : reason === "EXPERT_CANCELLED" ? "CANCELLED" : "NO_RESPONSE");

export async function refundNow(db: Tx, bookingId: number, viewer: string) {
  const b = await findBooking(db, bookingId, true);
  if (!b || b.requester_id !== viewer) throw missing();
  const rs = await db.queryOne<Rescue & Record<string, unknown>>(`${RESCUE} FOR UPDATE`, { id: b.id });
  if (!rs) throw conflict("There is nothing waiting for your choice");
  await db.execute("UPDATE gcode_booking_rescues SET status = 'REFUNDED', closed_at = now(), closed_by = 'REQUESTER' WHERE id = :id", { id: rs.id });
  await requestRefund(db, b.id, refundReason(rs.reason));
  return getBooking(db, b.id, viewer);
}

/** A window that ran out is refunded. */
export async function expireOpen(db: Tx): Promise<void> {
  const { rows } = await db.query<{ id: number; booking_id: number; reason: string }>(
    "SELECT id, booking_id, reason FROM gcode_booking_rescues WHERE status = 'OPEN' AND expires_at <= now() LIMIT 100",
  );
  for (const r of rows) {
    await db.execute("SAVEPOINT before_rescue");
    try {
      const closed = await db.execute(
        "UPDATE gcode_booking_rescues SET status = 'REFUNDED', closed_at = now(), closed_by = 'SYSTEM' WHERE id = :id AND status = 'OPEN'",
        { id: r.id },
      );
      if (closed) await requestRefund(db, r.booking_id, refundReason(r.reason));
    } catch (err) {
      console.error("[sweep] rescue", r.id, (err as Error).message);
      await db.execute("ROLLBACK TO SAVEPOINT before_rescue");
    }
  }
}
