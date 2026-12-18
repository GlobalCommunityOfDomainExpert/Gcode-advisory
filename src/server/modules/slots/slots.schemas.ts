import { ServiceError } from "../../http/service-error";

export type { Slot } from "../../../lib/booking/types";

/** A service as the calendar rules need it. Window dates are IST calendar days (YYYY-MM-DD). */
export interface ScheduledService {
  id: number;
  title: string;
  description: string | null;
  durationMin: number;
  bufferMin: number;
  rateMinor: number | null;
  windowMode: string;
  windowStart: string | null;
  windowEnd: string | null;
  /** Weekday (0 = Sunday) to opening hours, in minutes from IST midnight. */
  hours: ReadonlyMap<number, { startMin: number; endMin: number }>;
}

/** Everything that decides one expert's open slots. */
export interface ExpertSchedule {
  /** Published, an expert, and offering sessions (not community only). */
  listedAsProvider: boolean;
  canTakePaid: boolean;
  /** In display order. */
  services: ScheduledService[];
  daysOff: { from: string; to: string }[];
  /** Live bookings, as instants. */
  busy: { startMs: number; endMs: number }[];
}

/** An optional `YYYY-MM-DD` from the query string. */
export function parseDay(value: string | null): string | null {
  if (!value) return null;
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== value) throw new ServiceError(400, "Dates look like 2026-10-20");
  return value;
}
