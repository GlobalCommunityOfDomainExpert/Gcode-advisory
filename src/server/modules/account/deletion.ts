import { standalone, transaction } from "../../db/transaction";
import { cancelSplit } from "../booking/lifecycle";
import { conflict, count, HOUR, lockParty, type Tx } from "../booking/core";
import { requestRefund } from "../booking/money";
import { notify, whenIst } from "../booking/notify";
import { refundNow } from "../booking/rescue";

// Deleting an account (Postgres only). The user row is shared with GCODE Events and is referenced by bookings and the money
// records, so it is kept and emptied of personal details. Upcoming sessions are cancelled first:
//  - booker deleting: the normal cancellation rules decide the refund;
//  - expert deleting: every booker gets everything back, and if a confirmed session is less than LATE_HOURS away the
//    expert's unpaid earnings are held (the payout account is removed, so the weekly batch cannot pay them).

export const LATE_HOURS = 24;
export const DELETED_DOMAIN = "@deleted.invalid";

export interface SessionToCancel {
  bookingId: number;
  role: "expert" | "booker";
  with: string;
  startAt: string;
  status: string;
  paidMinor: number;
  refundMinor: number;
  late: boolean;
}

export interface DeletionPreview {
  blocked: string | null;
  sessions: SessionToCancel[];
  /** What the expert is owed or will be owed, and whether deleting now holds it back. */
  unpaidMinor: number;
  holdsEarnings: boolean;
}

interface Row {
  id: number;
  requester_id: string;
  expert_id: string;
  status: string;
  start_at: Date;
  end_at: Date;
  other: string;
}

const upcoming = async (db: Tx, userId: string) =>
  (
    await db.query<Row & Record<string, unknown>>(
      `SELECT b.id, b.requester_id::text AS requester_id, b.expert_id::text AS expert_id, b.status, b.start_at, b.end_at, u.full_name AS other
         FROM gcode_bookings b
         JOIN gcode_users u ON u.user_id = CASE WHEN b.expert_id = :userId THEN b.requester_id ELSE b.expert_id END
        WHERE (b.expert_id = :userId OR b.requester_id = :userId) AND b.status IN ('PENDING_PAYMENT', 'PENDING', 'SCHEDULED') AND b.end_at > now()
        ORDER BY b.start_at`,
      { userId },
    )
  ).rows;

const unpaid = async (db: Tx, userId: string) =>
  (await count(db, "SELECT COALESCE(SUM(amount_minor), 0) AS n FROM gcode_ledger WHERE user_id = :userId AND type IN ('RELEASED', 'PAYOUT')", { userId })) +
  (await count(db, "SELECT COALESCE(SUM(in_escrow_minor), 0) AS n FROM v_gcode_booking_escrow WHERE expert_id = :userId AND in_escrow_minor > 0", { userId }));

export async function preview(db: Tx, userId: string): Promise<DeletionPreview> {
  const now = Date.now();
  const rows = await upcoming(db, userId);
  const running = rows.find((r) => r.status === "SCHEDULED" && r.start_at.getTime() <= now);
  const sessions: SessionToCancel[] = [];
  for (const r of rows.filter((x) => x !== running)) {
    const role = r.expert_id === userId ? "expert" : "booker";
    const q = await cancelSplit(db, r.id, role === "expert" ? "EXPERT" : "REQUESTER");
    sessions.push({
      bookingId: r.id,
      role,
      with: r.other,
      startAt: r.start_at.toISOString(),
      status: r.status,
      paidMinor: q.paid,
      refundMinor: role === "expert" ? q.paid : q.refund,
      late: r.status === "SCHEDULED" && r.start_at.getTime() - now < LATE_HOURS * HOUR,
    });
  }
  const owed = await unpaid(db, userId);
  return {
    blocked: running ? "A session is going on right now. You can delete your account once it has ended." : null,
    sessions,
    unpaidMinor: owed,
    holdsEarnings: owed > 0 && sessions.some((s) => s.role === "expert" && s.late),
  };
}

async function cancelFor(db: Tx, userId: string, s: SessionToCancel): Promise<void> {
  await lockParty(db, s.bookingId, userId);
  if (s.status === "PENDING_PAYMENT") {
    // nothing was paid; a payment that still arrives is refunded because the booking no longer waits for it
    await db.execute("UPDATE gcode_booking_payments SET status = 'EXPIRED', updated_at = now() WHERE booking_id = :id AND status = 'CREATED'", { id: s.bookingId });
    await db.execute(
      "UPDATE gcode_bookings SET status = 'ABANDONED', cancelled_by = 'SYSTEM', reason = 'PAYMENT_TIMEOUT', updated_at = now() WHERE id = :id",
      { id: s.bookingId },
    );
    return;
  }
  const by = s.role === "expert" ? "EXPERT" : "REQUESTER";
  const q = await cancelSplit(db, s.bookingId, by);
  const refund = by === "EXPERT" ? q.paid : q.refund;
  const kept = q.paid - refund;
  await db.execute(
    `UPDATE gcode_bookings SET status = 'CANCELLED', cancelled_by = :by, reason = :reason, reason_note = :note, expires_at = NULL, updated_at = now(),
            cancel_rule_id = :ruleId, cancel_kept_minor = :kept, cancel_provider_pct = :pct
      WHERE id = :id`,
    {
      by,
      reason: by === "EXPERT" ? "XCANCEL_OTHER" : "CANCEL_OTHER",
      note: "The account was deleted",
      ruleId: q.ruleId,
      kept: kept > 0 ? kept : null,
      pct: kept > 0 ? q.providerPct : null,
      id: s.bookingId,
    },
  );
  await db.execute("UPDATE gcode_booking_reschedules SET status = 'EXPIRED', responded_at = now() WHERE booking_id = :id AND status = 'PROPOSED'", {
    id: s.bookingId,
  });
  if (refund > 0) await requestRefund(db, s.bookingId, "CANCELLED", refund);
  await notify(db, s.bookingId, by === "EXPERT" ? "CANCELLED_BY_EXPERT" : "CANCELLED_BY_REQUESTER");
}

/** Personal details that only belong to this person. Bookings, services (bookings point at them), ratings and money rows stay. */
const PERSONAL = [
  "gcode_profile_career",
  "gcode_profile_contacts",
  "gcode_profile_education",
  "gcode_profile_files",
  "gcode_profile_skills",
  "gcode_profile_private",
  "gcode_bookmarks",
  "gcode_expert_domains",
  "gcode_fresher_projects",
  "gcode_startup_details",
  "gcode_institution_details",
  "gcode_days_off",
  "gcode_notify_prefs",
  "gcode_notifications",
];

async function erase(db: Tx, userId: string): Promise<void> {
  for (const table of PERSONAL) await db.execute(`DELETE FROM ${table} WHERE user_id = :userId`, { userId });
  await db.execute("DELETE FROM gcode_bookmarks WHERE target_id = :userId", { userId });
  await db.execute("DELETE FROM gcode_service_availability WHERE service_id IN (SELECT id FROM gcode_services WHERE user_id = :userId)", { userId });
  await db.execute(
    `UPDATE gcode_profiles SET details = '{}'::jsonb, headline = NULL, pitch = NULL, display_name = NULL, public_slug = NULL, completeness = 0,
            published = 'N', published_at = NULL, deactivated_at = coalesce(deactivated_at, now()) WHERE user_id = :userId`,
    { userId },
  );
  await db.execute(
    `UPDATE gcode_users SET email = :email, full_name = 'Deleted user', password_hash = NULL, phone = NULL, is_phone_verified = 'N',
            location = NULL, short_bio = NULL, profile_photo_url = NULL, banner_image_url = NULL, is_profile_complete = 'N', is_partner = 'N'
      WHERE user_id = :userId`,
    { email: `deleted+${userId}${DELETED_DOMAIN}`, userId },
  );
}

export interface Deleted {
  email: string;
  name: string;
  sessions: SessionToCancel[];
  heldEarnings: boolean;
  /** Photo addresses in object storage, to remove once the deletion is saved. */
  files: string[];
}

export async function remove(db: Tx, userId: string): Promise<Deleted> {
  const me = await db.queryOne<{ email: string; full_name: string }>("SELECT email, full_name FROM gcode_users WHERE user_id = :userId FOR UPDATE", { userId });
  if (!me || me.email.endsWith(DELETED_DOMAIN)) throw conflict("This account is already deleted");
  const plan = await preview(db, userId);
  if (plan.blocked) throw conflict(plan.blocked);

  for (const s of plan.sessions) await cancelFor(db, userId, s);
  // sessions already cancelled where this booker had not yet chosen between a new time and a refund
  const { rows: waiting } = await db.query<{ id: number }>(
    `SELECT b.id FROM gcode_bookings b JOIN gcode_booking_rescues r ON r.booking_id = b.id AND r.status = 'OPEN' WHERE b.requester_id = :userId`,
    { userId },
  );
  for (const w of waiting) await refundNow(db, w.id, userId);

  // Money still owed is paid to the payout account by the weekly batch, unless it is being held.
  if (plan.holdsEarnings || plan.unpaidMinor <= 0) await db.execute("DELETE FROM gcode_payout_accounts WHERE user_id = :userId", { userId });

  const { rows: files } = await db.query<{ object_url: string }>(
    "SELECT object_url FROM gcode_profile_files WHERE user_id = :userId AND object_url IS NOT NULL",
    { userId },
  );
  await erase(db, userId);
  return { email: me.email, name: me.full_name, sessions: plan.sessions, heldEarnings: plan.holdsEarnings, files: files.map((f) => f.object_url) };
}

const rupees = (minor: number) => `₹${(minor / 100).toFixed(2)}`;

/** The words of the confirmation sent to the person who deleted their account. */
export function farewell(d: Deleted): string[] {
  const lines = d.sessions.map(
    (s) => `Cancelled: session with ${s.with} on ${whenIst(new Date(s.startAt))}${s.role === "booker" && s.paidMinor > 0 ? `. Refund: ${rupees(s.refundMinor)} of ${rupees(s.paidMinor)}` : ""}.`,
  );
  return [
    `Hello ${d.name},`,
    "Your GCODE account has been deleted and your personal details removed. Records of past sessions and payments are kept, as we are required to.",
    ...lines,
    ...(d.heldEarnings ? [`Because a confirmed session was less than ${LATE_HOURS} hours away, your unpaid earnings are on hold. Reply to GCODE support about them.`] : []),
  ];
}

export const deletionService = {
  preview: async (userId: string) => preview(await standalone(), userId),
  remove: (userId: string) => transaction((db) => remove(db, userId)),
};
