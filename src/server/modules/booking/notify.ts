import { findBooking, type Booking, type Tx } from "./core";
import { setting } from "../../settings";

// GCODE_NOTIFY_API.NOTIFY: who hears what, and the words. Every message is stored for the bell. There is no mail
// sender on Postgres (APEX_MAIL was Oracle's), so a message that should be emailed stays email_status = 'PENDING'.

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function ist(d: Date) {
  const t = new Date(d.getTime() + 330 * 60_000);
  const h = t.getUTCHours();
  return {
    day: DAYS[t.getUTCDay()],
    date: t.getUTCDate(),
    month: MONTHS[t.getUTCMonth()],
    year: t.getUTCFullYear(),
    hour: h % 12 || 12,
    minute: String(t.getUTCMinutes()).padStart(2, "0"),
    half: h < 12 ? "AM" : "PM",
    minuteOfDay: h * 60 + t.getUTCMinutes(),
  };
}
const two = (n: number) => String(n).padStart(2, "0");

/** "Mon, 05 Oct 2026 at 09:00 AM IST" */
export function whenIst(d: Date): string {
  const t = ist(d);
  return `${t.day}, ${two(t.date)} ${t.month} ${t.year} at ${two(t.hour)}:${t.minute} ${t.half} IST`;
}

/** "Mon, 5 Oct · 9:00 AM" */
export function whenShort(d: Date): string {
  const t = ist(d);
  return `${t.day}, ${t.date} ${t.month} · ${t.hour}:${t.minute} ${t.half}`;
}

export function inQuietHours(nowMs: number, from: number, to: number): boolean {
  const now = ist(new Date(nowMs)).minuteOfDay;
  return from <= to ? now >= from && now < to : now >= from || now < to;
}

interface Person {
  id: string;
  name: string;
}

interface Proposal {
  proposed_by: string;
  proposed_start: Date;
  reason: string;
  reason_note: string | null;
}

interface Context {
  db: Tx;
  b: Booking;
  requester: Person;
  expert: Person;
  site: string;
  when: string;
  respondBy: string;
  reason: string | null;
  /** 1 when the booker can still keep this paid session (another time or expert). */
  saved: boolean;
  proposal: Proposal | null;
}

interface Message {
  to: string;
  title: string;
  paragraphs: string[];
  link?: string;
}

const KEEP =
  "Your payment is safe and nothing has been refunded yet. You can keep your session: pick another time with %s, or another expert at the same price. Or ask for your money back. We will refund you on our own if you do not choose in time.";

function reminder(c: Context, to: Person, other: Person, soon: boolean): Message {
  const { b, when } = c;
  return {
    to: to.id,
    title: soon ? `Starting soon: your session with ${other.name}` : `Reminder: your session with ${other.name} is tomorrow`,
    paragraphs: [
      `Hello ${to.name},`,
      soon
        ? `"${b.service_title}" with ${other.name} starts in about 10 minutes, at ${when}.`
        : `A reminder that "${b.service_title}" with ${other.name} is on ${when} (${b.duration_min} min).`,
      "The room opens 10 minutes before the start. Join from the call page; never use a video link someone sends you.",
    ],
    link: b.call_slug ? `${c.site}/call/${b.call_slug}` : undefined,
  };
}

/** A request that fell through: keep the paid session, or look for someone else. */
function afterRefusal(c: Context, again: string): { paragraphs: string[]; link: string } {
  return c.saved
    ? { paragraphs: [KEEP.replace("%s", c.expert.name)], link: `${c.site}/bookings` }
    : { paragraphs: [again], link: `${c.site}/directory` };
}

async function message(type: string, c: Context): Promise<Message | null> {
  const { db, b, requester: rq, expert: ex, when, respondBy, reason, proposal } = c;
  const session = `"${b.service_title}"`;
  const hello = (p: Person) => `Hello ${p.name},`;
  const because = reason ? [`Reason: ${reason}`] : [];
  const receipt = `${c.site}/bookings/${b.id}/receipt`;
  const rate = `${c.site}/bookings?tab=completed`;
  const to = (p: Person, title: string, paragraphs: string[], link?: string): Message => ({ to: p.id, title, paragraphs: [hello(p), ...paragraphs], link });

  // the reschedule messages: who proposed, and who has to answer
  const prop = proposal && (proposal.proposed_by === rq.id ? rq : ex);
  const other = proposal && (proposal.proposed_by === rq.id ? ex : rq);

  switch (type) {
    case "REQUEST_SENT":
      return to(rq, `Your request to ${ex.name} was sent`, [
        `You asked ${ex.name} for ${session} on ${when} (${b.duration_min} min).`,
        `They have until ${respondBy} to answer. We will email you either way.`,
      ]);
    case "NEW_REQUEST": {
      const note = b.note === null ? [] : [`Their message: "${[...b.note].slice(0, 300).join("")}${[...b.note].length > 300 ? "..." : ""}"`];
      return to(ex, `New session request from ${rq.name}`, [
        `${rq.name} would like ${session} on ${when} (${b.duration_min} min).`,
        ...note,
        `Please accept or decline by ${respondBy}. If you do not answer, the request expires.`,
      ]);
    }
    case "REMINDER_EXPERT":
      return to(ex, `Reminder: ${rq.name} is waiting for your answer`, [
        `${rq.name} asked for ${session} on ${when} and has not heard from you yet.`,
        `The request expires on ${respondBy}.`,
      ]);
    case "ACCEPTED":
      return to(rq, `${ex.name} accepted your session`, [
        `Good news: ${ex.name} accepted ${session} on ${when} (${b.duration_min} min).`,
        "You will get a reminder before it starts, and the join button appears in My bookings.",
      ]);
    case "ACCEPTED_EXPERT":
      return to(ex, `Session confirmed with ${rq.name}`, [
        `You accepted ${session} with ${rq.name} on ${when} (${b.duration_min} min). It is in your calendar of bookings.`,
      ]);
    case "DECLINED": {
      const next = afterRefusal(c, "You can pick another time, or another expert, from the directory.");
      return to(rq, `${ex.name} couldn't take your session`, [`${ex.name} declined ${session} on ${when}.`, ...because, ...next.paragraphs], next.link);
    }
    case "CANCELLED_BY_REQUESTER":
      return to(ex, `${rq.name} cancelled the session on ${when}`, [
        `${rq.name} cancelled ${session} planned for ${when}. The time is free again.`,
        ...because,
      ]);
    case "CANCELLED_BY_EXPERT": {
      const next = afterRefusal(c, "You can book another time, or another expert, from the directory.");
      return to(rq, `${ex.name} cancelled your session on ${when}`, [`${ex.name} cancelled ${session} planned for ${when}. We are sorry.`, ...because, ...next.paragraphs], next.link);
    }
    case "EXPIRED": {
      const next = afterRefusal(c, "You can try another time, or another expert.");
      return to(rq, `${ex.name} didn't answer in time`, [`Your request for ${session} on ${when} expired because ${ex.name} did not answer in time.`, ...next.paragraphs], next.link);
    }
    case "EXPIRED_EXPERT":
      return to(ex, "A session request expired", [`The request from ${rq.name} for ${session} on ${when} expired because it was not answered in time.`]);
    case "REMINDER_24H_REQUESTER":
      return reminder(c, rq, ex, false);
    case "REMINDER_24H_EXPERT":
      return reminder(c, ex, rq, false);
    case "REMINDER_10M_REQUESTER":
      return reminder(c, rq, ex, true);
    case "REMINDER_10M_EXPERT":
      return reminder(c, ex, rq, true);
    case "REFUND_NO_SHOW":
      return to(
        rq,
        `Your refund for the session with ${ex.name} has started`,
        [
          `${session} on ${when}${b.outcome === "BOTH_NO_SHOW" ? " did not take place: nobody joined the call." : ` did not take place: ${ex.name} did not join the call.`}`,
          "We are returning the full amount to the account you paid from. It usually arrives within 5 to 7 working days, and we will email you when it has been sent.",
        ],
        receipt,
      );
    case "REFUND_CREDITED":
      return to(rq, "Your refund has been sent", [`We sent your refund for ${session} with ${ex.name} back to the account you paid from. Your bank may take a few working days to show it.`], receipt);
    case "RESCHEDULE_PROPOSED":
      if (!proposal || !prop || !other) return null;
      return to(other, "Reschedule requested", [
        `${prop.name} proposed ${whenShort(proposal.proposed_start)}. Accept or decline.`,
        `They would like to move ${session} from ${whenIst(b.start_at)} to ${whenIst(proposal.proposed_start)} (${b.duration_min} min).`,
        ...because,
        "Your original time stands until you accept. If you decline, nothing changes.",
      ]);
    case "RESCHEDULE_ACCEPTED":
      if (!proposal || !prop || !other) return null;
      return to(prop, `New time confirmed with ${other.name}`, [
        `${other.name} accepted the new time. ${session} is now on ${whenIst(proposal.proposed_start)} (${b.duration_min} min).`,
        "Your reminders will follow the new time. Nothing changes about the payment.",
      ]);
    case "RESCHEDULE_DECLINED":
      if (!proposal || !prop || !other) return null;
      return to(prop, `${other.name} kept the original time`, [
        `${other.name} did not accept the new time. ${session} stays on ${whenIst(b.start_at)}.`,
        "You can suggest another time, or cancel if the original no longer works.",
      ]);
    case "RESCHEDULE_WITHDRAWN":
      if (!proposal || !prop || !other) return null;
      return to(other, `${prop.name} withdrew the new time`, [
        `${prop.name} took back the suggestion to move ${session}. It stays on ${whenIst(b.start_at)}. You do not need to do anything.`,
      ]);
    case "RATING_REQUEST":
      return to(rq, `How was your session with ${ex.name}?`, [`${session} with ${ex.name} on ${when} is done. Your rating helps other people choose, and it takes a few seconds.`], rate);
    case "RATING_REQUEST_EXPERT":
      return to(ex, `How was your session with ${rq.name}?`, [`${session} with ${rq.name} on ${when} is done. Your rating of the booker is private: only GCODE sees it, never the booker or the public.`], rate);
    case "REPORT_RECEIVED_REQUESTER":
      return to(rq, "We received your report", [
        `Thank you for telling us about ${session} with ${ex.name} on ${when}. Our team will look at it and reply within 2 working days.`,
        "Nothing is refunded before our team has decided, and you will see the decision in My bookings.",
      ]);
    case "REPORT_RECEIVED_EXPERT":
      return to(ex, "We received your report", [`Thank you for telling us about ${session} with ${rq.name} on ${when}. Our team will look at it and reply within 2 working days.`]);
    case "REPORT_RESOLVED_REQUESTER": {
      const { rows } = await db.query<{ status: string; resolution_note: string | null }>(
        "SELECT status, resolution_note FROM gcode_reports WHERE booking_id = :id AND reporter_id = :userId",
        { id: b.id, userId: rq.id },
      );
      return to(rq, "Our decision on your report", [
        `We looked at your report about ${session} with ${ex.name} on ${when}.`,
        ...rows.map((x) => `${x.status === "REFUNDED" ? "We are refunding your payment." : "We did not find grounds for a refund."} ${x.resolution_note ?? ""}`),
      ]);
    }
    case "REPORT_RESOLVED_EXPERT": {
      const { rows } = await db.query<{ resolution_note: string | null }>(
        "SELECT resolution_note FROM gcode_reports WHERE booking_id = :id AND reporter_id = :userId",
        { id: b.id, userId: ex.id },
      );
      return to(ex, "Our decision on your report", [
        `We looked at your report about ${session} with ${rq.name} on ${when}.`,
        ...rows.map((x) => x.resolution_note ?? ""),
      ]);
    }
    default:
      return null;
  }
}

const withNote = (label: string | null, note: string | null) => (label === null ? note : note === null ? label : `${label}: ${note}`);

async function reasonText(db: Tx, code: string | null, note: string | null): Promise<string | null> {
  const row = code === null ? null : await db.queryOne<{ label: string }>("SELECT label FROM gcode_booking_reasons WHERE code = :code", { code });
  return withNote(row?.label ?? null, note);
}

/** Writes one notification. The same one twice (booking, person, type, ref) is silently skipped. */
export async function notify(db: Tx, bookingId: number, type: string, refId: number | null = null): Promise<void> {
  const b = await findBooking(db, bookingId);
  if (!b) return;
  const { rows: people } = await db.query<{ id: string; name: string }>(
    "SELECT user_id::text AS id, full_name AS name FROM gcode_users WHERE user_id IN (:rq, :ex)",
    { rq: b.requester_id, ex: b.expert_id },
  );
  const requester = people.find((p) => p.id === b.requester_id);
  const expert = people.find((p) => p.id === b.expert_id);
  if (!requester || !expert) return;

  const site = ((setting("SITE_URL") ?? process.env.NEXT_PUBLIC_SITE_URL) || "http://localhost:3000").replace(/\/+$/, "");
  let proposal: Proposal | null = null;
  if (type.startsWith("RESCHEDULE_")) {
    proposal =
      refId === null
        ? null
        : await db.queryOne<Proposal & Record<string, unknown>>(
            "SELECT proposed_by::text AS proposed_by, proposed_start, reason, reason_note FROM gcode_booking_reschedules WHERE id = :refId AND booking_id = :id",
            { refId, id: b.id },
          );
    if (!proposal) return;
  }
  const saved =
    ["DECLINED", "CANCELLED_BY_EXPERT", "EXPIRED"].includes(type) &&
    !!(await db.queryOne("SELECT 1 AS found FROM gcode_booking_rescues WHERE booking_id = :id AND status = 'OPEN'", { id: b.id }));

  const m = await message(type, {
    db,
    b,
    requester,
    expert,
    site,
    when: whenIst(b.start_at),
    respondBy: b.expires_at ? whenIst(b.expires_at) : "",
    reason: proposal ? await reasonText(db, proposal.reason, proposal.reason_note) : await reasonText(db, b.reason, b.reason_note),
    saved,
    proposal,
  });
  if (!m) return;

  const prefs = await db.queryOne<{ in_app_on: string; email_on: string; quiet_on: string; quiet_from_min: number; quiet_to_min: number }>(
    "SELECT in_app_on, email_on, quiet_on, quiet_from_min, quiet_to_min FROM gcode_notify_prefs WHERE user_id = :userId",
    { userId: m.to },
  );
  const quiet =
    prefs?.quiet_on === "Y" && !type.startsWith("REMINDER_10M") && inQuietHours(Date.now(), prefs.quiet_from_min, prefs.quiet_to_min);
  const email = prefs?.email_on === "N" || quiet ? "SKIPPED" : "PENDING";
  const body = m.paragraphs.map((p) => `${p}\n\n`).join("");

  await db.execute(
    `INSERT INTO gcode_notifications (user_id, type, booking_id, ref_id, title, body, link, in_app, email_status)
     VALUES (:userId, :type, :bookingId, :refId, :title, :body, :link, :inApp, :email)
     ON CONFLICT DO NOTHING`,
    {
      userId: m.to,
      type,
      bookingId: b.id,
      refId,
      title: m.title,
      body: [...body].slice(0, 2000).join(""),
      link: m.link ?? `${site}/bookings`,
      inApp: prefs?.in_app_on === "N" ? "N" : "Y",
      email,
    },
  );
}
