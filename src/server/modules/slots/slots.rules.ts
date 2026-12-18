import type { ExpertSchedule, ScheduledService } from "./slots.schemas";

// The calendar rules of GCODE_SLOTS_API, with no database in them. India has no daylight saving: IST is always +05:30.
const IST_MIN = 330;
const DAY_MS = 86_400_000;
/** How far ahead a ROLLING service (or an UNTIL one with no end) can be booked. */
const ROLLING_DAYS = 60;

export const todayIst = (nowMs: number) => new Date(nowMs + IST_MIN * 60_000).toISOString().slice(0, 10);

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export const isoSeconds = (ms: number) => `${new Date(ms).toISOString().slice(0, 19)}Z`;

/** The single bookable rule. While payments are off (or there is no payout account) only a free service counts. */
export function isBookable(e: ExpertSchedule): boolean {
  return e.listedAsProvider && e.services.some((s) => s.rateMinor !== null && (s.rateMinor === 0 || e.canTakePaid) && s.hours.size > 0);
}

/** Open start times (epoch ms) for one service on one IST day. */
export function slotsForDay(e: ExpertSchedule, s: ScheduledService, day: string, nowMs: number): number[] {
  const today = todayIst(nowMs);
  if (s.rateMinor === null || day < today) return [];
  // slots are only ever shown for an expert who can be booked: an unpublished profile reveals nothing
  if (!isBookable(e)) return [];
  if (s.rateMinor > 0 && !e.canTakePaid) return [];

  const horizon = addDays(today, ROLLING_DAYS);
  if (s.windowMode === "UNTIL") {
    if (s.windowStart && day < s.windowStart) return [];
    if (s.windowEnd && day > s.windowEnd) return [];
    if (!s.windowEnd && day > horizon) return [];
  } else if (day > horizon) return [];

  const midnightUtc = Date.parse(`${day}T00:00:00Z`);
  const hours = s.hours.get(new Date(midnightUtc).getUTCDay());
  if (!hours || e.daysOff.some((d) => day >= d.from && day <= d.to)) return [];

  const out: number[] = [];
  const step = s.durationMin + s.bufferMin;
  for (let t = hours.startMin; step > 0 && t + s.durationMin <= hours.endMin; t += step) {
    const start = midnightUtc + (t - IST_MIN) * 60_000;
    if (start <= nowMs) continue;
    // a live booking blocks the slot, with this service's buffer on both sides
    const taken = e.busy.some((b) => b.startMs < start + step * 60_000 && b.endMs + s.bufferMin * 60_000 > start);
    if (!taken) out.push(start);
  }
  return out;
}

/** The first open slot within `span` days of `from` (never before today). */
export function firstSlot(e: ExpertSchedule, s: ScheduledService, from: string | null, span: number, nowMs: number): number | null {
  const today = todayIst(nowMs);
  const start = from && from > today ? from : today;
  for (let i = 0; i < Math.min(span, 90); i++) {
    const [slot] = slotsForDay(e, s, addDays(start, i), nowMs);
    if (slot !== undefined) return slot;
  }
  return null;
}

/** Earliest open slot over all of an expert's services, two weeks ahead (the card's "next slot" cue). */
export function nextSlot(e: ExpertSchedule, nowMs: number): number | null {
  const firsts = e.services.map((s) => firstSlot(e, s, null, 14, nowMs)).filter((t): t is number => t !== null);
  return firsts.length ? Math.min(...firsts) : null;
}
