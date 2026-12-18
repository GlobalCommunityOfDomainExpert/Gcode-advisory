import { count, HOLD_DAYS, type Tx } from "./core";
import { expireStale } from "./lifecycle";
import { releaseCancelKept, requestRefund, settleMoney } from "./money";
import { notify } from "./notify";
import { expireOpen, openRescue } from "./rescue";

// GCODE_BOOKING_API.SWEEP, the job Oracle ran every five minutes: timeouts, outcomes, money, reminders.

const MIN_SECONDS = 120; // in the video room for less than this is not attending

/** A session that ended 15 minutes ago is completed, with who turned up. */
async function settleOutcomes(db: Tx): Promise<void> {
  const { rows } = await db.query<{ id: number; expert: string; requester: string; meeting_provider: string | null; end_at: Date }>(
    `SELECT id, expert_id::text AS expert, requester_id::text AS requester, meeting_provider, end_at FROM gcode_bookings
      WHERE status = 'SCHEDULED' AND end_at + interval '15 minutes' <= now()`,
  );
  for (const r of rows) {
    const video = await db.queryOne<{ n: number; expert: number; requester: number }>(
      `SELECT COUNT(*) AS n,
              COALESCE(MAX(seconds) FILTER (WHERE role = 'EXPERT'), 0) AS expert,
              COALESCE(MAX(seconds) FILTER (WHERE role = 'REQUESTER'), 0) AS requester
         FROM gcode_booking_attendance WHERE booking_id = :id AND source = 'VIDEO'`,
      { id: r.id },
    );
    let expertIn: boolean;
    let requesterIn: boolean;
    if (Number(video?.n)) {
      expertIn = Number(video!.expert) >= MIN_SECONDS;
      requesterIn = Number(video!.requester) >= MIN_SECONDS;
    } else {
      // the vendor's report has not arrived yet: wait up to two hours for it
      if (r.meeting_provider === "ZOHO" && r.end_at.getTime() + 2 * 3_600_000 > Date.now()) continue;
      const joined = (userId: string) => count(db, "SELECT COUNT(*) AS n FROM gcode_booking_joins WHERE booking_id = :id AND user_id = :userId::numeric", { id: r.id, userId });
      expertIn = (await joined(r.expert)) > 0;
      requesterIn = (await joined(r.requester)) > 0;
    }
    const outcome = expertIn && requesterIn ? "ATTENDED" : requesterIn ? "EXPERT_NO_SHOW" : expertIn ? "REQUESTER_NO_SHOW" : "BOTH_NO_SHOW";
    await db.execute(
      "UPDATE gcode_bookings SET status = 'COMPLETED', outcome = :outcome, completed_at = now(), updated_at = now() WHERE id = :id AND status = 'SCHEDULED'",
      { outcome, id: r.id },
    );
  }
}

/** One booking's money at a time: a failure leaves the others untouched. */
async function each(db: Tx, sql: string, work: (id: number) => Promise<void>): Promise<void> {
  const { rows } = await db.query<{ id: number }>(sql);
  for (const { id } of rows) {
    await db.execute("SAVEPOINT before_money");
    try {
      await work(id);
    } catch (err) {
      console.error("[sweep] money", id, (err as Error).message);
      await db.execute("ROLLBACK TO SAVEPOINT before_money");
    }
  }
}

async function sendReminders(db: Tx): Promise<void> {
  const { rows } = await db.query<{ id: number; due24: number; due10: number }>(
    `SELECT b.id,
            CASE WHEN b.start_at - now() > interval '15 minutes' AND (b.accepted_at IS NULL OR b.accepted_at <= b.start_at - interval '24 hours') THEN 1 ELSE 0 END AS due24,
            CASE WHEN b.start_at - now() <= interval '10 minutes' AND (b.accepted_at IS NULL OR b.accepted_at <= b.start_at - interval '10 minutes') THEN 1 ELSE 0 END AS due10
       FROM gcode_bookings b
      WHERE b.status = 'SCHEDULED' AND b.start_at > now() AND b.start_at - now() <= interval '24 hours'`,
  );
  for (const r of rows) {
    if (r.due24 === 1) {
      await notify(db, r.id, "REMINDER_24H_REQUESTER");
      await notify(db, r.id, "REMINDER_24H_EXPERT");
    }
    if (r.due10 === 1) {
      await notify(db, r.id, "REMINDER_10M_REQUESTER");
      await notify(db, r.id, "REMINDER_10M_EXPERT");
    }
  }
}

export async function sweep(db: Tx): Promise<{ ran: boolean }> {
  // two schedulers at once would do the same work twice
  const lock = await db.queryOne<{ got: boolean }>("SELECT pg_try_advisory_xact_lock(hashtext('gcode_booking_sweep')) AS got");
  if (!lock?.got) return { ran: false };

  await expireStale(db);
  await settleOutcomes(db);
  await each(
    db,
    `SELECT b.id FROM gcode_bookings b
      WHERE b.status = 'COMPLETED' AND b.outcome IS NOT NULL
        AND (b.outcome NOT IN ('ATTENDED', 'REQUESTER_NO_SHOW') OR b.completed_at <= now() - make_interval(days => ${HOLD_DAYS}))
        AND EXISTS (SELECT 1 FROM gcode_booking_payments pa WHERE pa.booking_id = b.id AND pa.status = 'PAID')
        AND NOT EXISTS (SELECT 1 FROM gcode_ledger l WHERE l.booking_id = b.id AND l.type IN ('RELEASED', 'REFUNDED'))
        AND NOT EXISTS (SELECT 1 FROM gcode_refunds rf WHERE rf.booking_id = b.id)
      LIMIT 100`,
    (id) => settleMoney(db, id),
  );
  await each(
    db,
    `SELECT b.id FROM gcode_bookings b
      WHERE b.status = 'CANCELLED' AND b.cancel_kept_minor > 0
        AND NOT EXISTS (SELECT 1 FROM gcode_ledger l WHERE l.booking_id = b.id AND l.type IN ('RELEASED', 'FEE'))
      LIMIT 100`,
    (id) => releaseCancelKept(db, id),
  );
  await sendReminders(db);
  await expireOpen(db);
  await db.execute(
    `UPDATE gcode_booking_reschedules m SET status = 'EXPIRED', responded_at = now()
      WHERE m.status = 'PROPOSED'
        AND (m.proposed_start <= now()
             OR EXISTS (SELECT 1 FROM gcode_bookings b WHERE b.id = m.booking_id AND (b.status NOT IN ('SCHEDULED', 'PENDING') OR b.start_at <= now())))`,
  );

  const rating = await db.query<{ id: number; ask_req: number; ask_exp: number }>(
    `SELECT b.id,
            CASE WHEN NOT EXISTS (SELECT 1 FROM gcode_ratings g WHERE g.booking_id = b.id AND g.rater_id = b.requester_id)
                  AND NOT EXISTS (SELECT 1 FROM gcode_notifications n WHERE n.booking_id = b.id AND n.type = 'RATING_REQUEST') THEN 1 ELSE 0 END AS ask_req,
            CASE WHEN NOT EXISTS (SELECT 1 FROM gcode_ratings g WHERE g.booking_id = b.id AND g.rater_id = b.expert_id)
                  AND NOT EXISTS (SELECT 1 FROM gcode_notifications n WHERE n.booking_id = b.id AND n.type = 'RATING_REQUEST_EXPERT') THEN 1 ELSE 0 END AS ask_exp
       FROM gcode_bookings b
      WHERE b.status = 'COMPLETED' AND b.outcome = 'ATTENDED' AND b.completed_at > now() - interval '14 days'
      LIMIT 100`,
  );
  for (const r of rating.rows) {
    if (r.ask_req === 1) await notify(db, r.id, "RATING_REQUEST");
    if (r.ask_exp === 1) await notify(db, r.id, "RATING_REQUEST_EXPERT");
  }

  const stale = await db.query<{ id: number }>("SELECT id FROM gcode_bookings WHERE status = 'PENDING' AND (expires_at <= now() OR start_at <= now())");
  for (const { id } of stale.rows) {
    const expired = await db.execute(
      "UPDATE gcode_bookings SET status = 'EXPIRED', cancelled_by = 'SYSTEM', reason = 'NO_RESPONSE', expires_at = NULL, updated_at = now() WHERE id = :id AND status = 'PENDING'",
      { id },
    );
    if (!expired) continue;
    if ((await openRescue(db, id, "NO_RESPONSE")) === null) await requestRefund(db, id, "NO_RESPONSE"); // nothing to refund on a free booking
    await notify(db, id, "EXPIRED");
    await notify(db, id, "EXPIRED_EXPERT");
  }

  const waiting = await db.query<{ id: number }>(
    `SELECT b.id FROM gcode_bookings b
      WHERE b.status = 'PENDING' AND b.expires_at > now() AND b.expires_at - now() <= interval '12 hours'
        AND EXISTS (SELECT 1 FROM gcode_notifications n WHERE n.booking_id = b.id AND n.type = 'NEW_REQUEST' AND n.created_at <= now() - interval '1 hour')`,
  );
  for (const { id } of waiting.rows) await notify(db, id, "REMINDER_EXPERT");
  return { ran: true };
}
