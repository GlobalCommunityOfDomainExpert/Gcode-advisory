import { BOOKING_COLUMNS, DAY, invalid, isParty, iso, LATE_MIN, MINUTE, missing, RATE_WINDOW_DAYS, type Booking, type Tx } from "./core";

// What the API says about a booking: GCODE_BOOKING_API.GET_JSON, LIST_JSON, REASONS_JSON and GCODE_REVIEWS_JSON.

type Named = Booking & { expert_name: string; requester_name: string; reason_label: string | null };

const NAMED = `SELECT ${BOOKING_COLUMNS}, ex.full_name AS expert_name, rq.full_name AS requester_name, rs.label AS reason_label
    FROM gcode_bookings b
    JOIN gcode_users ex ON ex.user_id = b.expert_id
    JOIN gcode_users rq ON rq.user_id = b.requester_id
    LEFT JOIN gcode_booking_reasons rs ON rs.code = b.reason`;

type Child = Record<string, unknown> & { booking_id: number };

/** One query for the whole page, then handed out per booking. */
async function children(db: Tx, sql: (ids: string) => string, ids: number[], binds: Record<string, string> = {}) {
  const list = ids.map((_, i) => `:b${i}`).join(",");
  const { rows } = await db.query<Child>(sql(list), { ...binds, ...Object.fromEntries(ids.map((id, i) => [`b${i}`, id])) });
  const out = new Map<number, Child[]>();
  for (const r of rows) out.set(r.booking_id, [...(out.get(r.booking_id) ?? []), r]);
  return out;
}

async function related(db: Tx, ids: number[], viewer: string) {
  return {
    rescues: await children(db, (l) => `SELECT booking_id, status, reason, expires_at FROM gcode_booking_rescues WHERE booking_id IN (${l}) AND status = 'OPEN' AND expires_at > now()`, ids),
    refunds: await children(db, (l) => `SELECT booking_id, status, amount_minor, due_by FROM gcode_refunds WHERE booking_id IN (${l}) ORDER BY id`, ids),
    paid: await children(db, (l) => `SELECT booking_id FROM gcode_booking_payments WHERE booking_id IN (${l}) AND status = 'PAID'`, ids),
    ratings: await children(db, (l) => `SELECT booking_id, rater_id::text AS rater_id, stars, comment_text, created_at FROM gcode_ratings WHERE booking_id IN (${l}) ORDER BY id`, ids),
    reports: await children(db, (l) => `SELECT booking_id, type, status, resolution_note, created_at FROM gcode_reports WHERE booking_id IN (${l}) AND reporter_id = :viewer::numeric`, ids, { viewer }),
    proposals: await children(db, (l) => `SELECT m.booking_id, m.id, m.proposed_by::text AS proposed_by, m.proposed_start, m.proposed_end, m.reason, m.reason_note, m.created_at, rs.label AS reason_label
       FROM gcode_booking_reschedules m LEFT JOIN gcode_booking_reasons rs ON rs.code = m.reason
      WHERE m.booking_id IN (${l}) AND m.status = 'PROPOSED'`, ids),
    moved: await children(db, (l) => `SELECT booking_id FROM gcode_booking_reschedules WHERE booking_id IN (${l}) AND status = 'ACCEPTED'`, ids),
  };
}

type Related = Awaited<ReturnType<typeof related>>;

function toObject(r: Named, viewer: string, rel: Related, now: number) {
  const isExpert = r.expert_id === viewer;
  const isRequester = r.requester_id === viewer;
  const start = r.start_at.getTime();
  const end = r.end_at.getTime();
  const answerable = r.expires_at !== null && r.expires_at.getTime() > now;
  const recent = r.completed_at === null || r.completed_at.getTime() > now - RATE_WINDOW_DAYS * DAY;

  const o: Record<string, unknown> = {
    id: r.id,
    serviceId: r.service_id,
    status: r.status,
    role: isExpert ? "expert" : "requester",
    requesterId: r.requester_id,
    requesterName: r.requester_name,
    expertId: r.expert_id,
    expertName: r.expert_name,
    serviceTitle: r.service_title,
    durationMin: r.duration_min,
    priceMinor: r.price_minor,
    feePct: r.fee_pct,
    startAt: iso(r.start_at),
    endAt: iso(r.end_at),
    note: r.note,
    expiresAt: iso(r.expires_at),
    paymentRequired: r.status === "PENDING_PAYMENT",
    cancelledBy: r.cancelled_by,
    reason: r.reason,
    reasonLabel: r.reason_label,
    reasonNote: r.reason_note,
    outcome: r.outcome,
  };
  if (r.status === "SCHEDULED") o.callSlug = r.call_slug;

  let rescueOpen = false;
  if (isRequester && ["DECLINED", "CANCELLED", "EXPIRED"].includes(r.status)) {
    for (const x of rel.rescues.get(r.id) ?? []) {
      o.rescue = { status: x.status, reason: x.reason, expiresAt: iso(x.expires_at as Date) };
      rescueOpen = true;
    }
  }
  if (isRequester) {
    for (const x of rel.refunds.get(r.id) ?? []) {
      o.refund = { status: x.status === "CREDITED" ? "DONE" : "IN_PROGRESS", amountMinor: x.amount_minor, dueBy: iso(x.due_by as Date) };
    }
    o.paid = rel.paid.has(r.id);
  }
  let rated = false;
  for (const x of rel.ratings.get(r.id) ?? []) {
    const rating = { stars: x.stars, comment: x.comment_text, createdAt: iso(x.created_at as Date) };
    if (x.rater_id === viewer) {
      rated = true;
      o.rating = rating;
    } else if (isExpert) o.receivedRating = rating;
  }
  let reported = false;
  for (const x of rel.reports.get(r.id) ?? []) {
    reported = true;
    o.report = { type: x.type, status: x.status, note: x.resolution_note, createdAt: iso(x.created_at as Date) };
  }
  let openBy: string | null = null;
  let openStart = 0;
  for (const x of rel.proposals.get(r.id) ?? []) {
    openBy = x.proposed_by as string;
    openStart = (x.proposed_start as Date).getTime();
    o.reschedule = {
      id: x.id,
      byMe: openBy === viewer,
      byName: openBy === r.requester_id ? r.requester_name : r.expert_name,
      startAt: iso(x.proposed_start as Date),
      endAt: iso(x.proposed_end as Date),
      reason: x.reason,
      reasonLabel: x.reason_label,
      note: x.reason_note,
      createdAt: iso(x.created_at as Date),
    };
  }
  if (r.status === "SCHEDULED" && rel.moved.has(r.id)) o.rescheduled = true;
  o.createdAt = iso(r.created_at);

  const actions: string[] = [];
  if (r.status === "PENDING" && isExpert && answerable && start > now && openBy === null) actions.push("accept", "decline");
  const answering = openBy !== null && start > now + 60 * MINUTE;
  if (["PENDING", "SCHEDULED"].includes(r.status) && start > now && !answering && !(r.status === "PENDING" && isExpert && answerable)) actions.push("cancel");
  if (r.status === "SCHEDULED" && end + LATE_MIN * MINUTE > now && !answering) actions.push("join");
  if (r.status === "SCHEDULED" || (r.status === "PENDING" && answerable)) {
    if (openBy === null) {
      if (start > now + 60 * MINUTE && r.service_id !== null) actions.push("reschedule");
    } else if (openBy === viewer) actions.push("reschedule_withdraw");
    else if (start > now && openStart > now) actions.push("reschedule_accept", "reschedule_decline");
  }
  if (
    r.status === "COMPLETED" && !rated && recent &&
    (r.outcome === "ATTENDED" || (r.outcome === "EXPERT_NO_SHOW" && isRequester) || (r.outcome === "REQUESTER_NO_SHOW" && isExpert))
  ) {
    actions.push("rate");
  }
  if (!reported && ((r.status === "COMPLETED" && recent) || (r.status === "SCHEDULED" && now >= start + 10 * MINUTE))) actions.push("report");
  if (rescueOpen) actions.push("rescue", "rescue_refund");
  o.actions = actions;
  return o;
}

export async function getBooking(db: Tx, id: number, viewer: string) {
  const row = await db.queryOne<Named & Record<string, unknown>>(`${NAMED} WHERE b.id = :id`, { id });
  if (!row || !isParty(row, viewer)) throw missing();
  return toObject(row, viewer, await related(db, [row.id], viewer), Date.now());
}

const OPEN_RESCUE = `EXISTS (SELECT 1 FROM gcode_booking_rescues rr WHERE rr.booking_id = b.id AND rr.status = 'OPEN' AND rr.expires_at > now() AND b.requester_id = :viewer::numeric)`;

const TABS = {
  upcoming: `(b.status IN ('PENDING_PAYMENT','PENDING','SCHEDULED') OR ${OPEN_RESCUE})`,
  completed: `b.status = 'COMPLETED'`,
  cancelled: `(b.status IN ('CANCELLED','DECLINED','EXPIRED','ABANDONED') AND NOT ${OPEN_RESCUE})`,
} as const;

export async function listBookings(db: Tx, viewer: string, viewAs: string | null, tabName: string | null, offset: number, limit: number) {
  const as = viewAs?.toLowerCase() || null;
  const tab = (tabName?.toLowerCase() || "upcoming") as keyof typeof TABS;
  if (as !== null && as !== "requester" && as !== "expert") throw invalid("as must be requester or expert");
  if (!Object.hasOwn(TABS, tab)) throw invalid("tab must be upcoming, completed or cancelled");
  const skip = Math.min(Math.max(offset, 0), 100_000);
  const take = Math.min(Math.max(limit, 1), 100);
  const mine =
    as === "requester" ? "b.requester_id = :viewer::numeric"
    : as === "expert" ? "b.expert_id = :viewer::numeric"
    : "(b.requester_id = :viewer::numeric OR b.expert_id = :viewer::numeric)";

  const counts = await db.queryOne<{ upcoming: number; completed: number; cancelled: number }>(
    `SELECT COUNT(*) FILTER (WHERE ${TABS.upcoming}) AS upcoming,
            COUNT(*) FILTER (WHERE ${TABS.completed}) AS completed,
            COUNT(*) FILTER (WHERE ${TABS.cancelled}) AS cancelled
       FROM gcode_bookings b WHERE ${mine}`,
    { viewer },
  );
  const { rows } = await db.query<Named & Record<string, unknown>>(
    `${NAMED} WHERE ${mine} AND ${TABS[tab]}
      ORDER BY b.start_at ${tab === "upcoming" ? "ASC" : "DESC"}, b.id
     OFFSET ${Math.trunc(skip)} LIMIT ${Math.trunc(take) + 1}`,
    { viewer },
  );
  const page = rows.slice(0, take);
  const rel = page.length ? await related(db, page.map((r) => r.id), viewer) : null;
  const now = Date.now();
  return {
    items: rel ? page.map((r) => toObject(r, viewer, rel, now)) : [],
    counts,
    tab,
    hasMore: rows.length > take,
  };
}

export async function reasons(db: Tx) {
  const { rows } = await db.query<{ code: string; action: string; actor: string; label: string; needs_note: string }>(
    `SELECT code, action, actor, label, needs_note FROM gcode_booking_reasons
      WHERE action IN ('DECLINE', 'CANCEL', 'RESCHEDULE') ORDER BY action, actor, sort_order, code`,
  );
  return rows.map((r) => ({
    action: r.action.toLowerCase(),
    actor: r.actor.toLowerCase(),
    code: r.code,
    label: r.label,
    needsNote: r.needs_note === "Y",
  }));
}

/** "Asha Rao" -> "Asha R." */
export function shortName(full: string | null): string | null {
  const words = (full ?? "").split(" ").filter(Boolean);
  const [first, last] = [words[0], words[words.length - 1]];
  if (!first) return null;
  return last === first ? first : `${first} ${[...last][0]}.`;
}

export async function reviews(db: Tx, userId: string, limit = 10) {
  const summary = await db.queryOne<{ rating_count: number; rating_avg: number }>(
    "SELECT rating_count, rating_avg FROM v_gcode_user_rating WHERE user_id = :userId::numeric",
    { userId },
  );
  const { rows } = await db.query<{ stars: number; comment_text: string | null; created_at: Date; full_name: string | null }>(
    `SELECT g.stars, g.comment_text, g.created_at, u.full_name
       FROM gcode_ratings g
       JOIN gcode_bookings bk ON bk.id = g.booking_id AND bk.expert_id = g.ratee_id
       JOIN gcode_users u ON u.user_id = g.rater_id
      WHERE g.ratee_id = :userId::numeric
      ORDER BY g.created_at DESC, g.id DESC LIMIT ${Math.min(Math.max(Math.trunc(limit), 1), 50)}`,
    { userId },
  );
  const count = Number(summary?.rating_count ?? 0);
  return {
    count,
    ...(count > 0 ? { average: summary!.rating_avg } : {}),
    items: rows.map((r) => ({ stars: r.stars, comment: r.comment_text, from: shortName(r.full_name), createdAt: iso(r.created_at) })),
  };
}
