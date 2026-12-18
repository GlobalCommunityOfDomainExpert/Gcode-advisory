import { timingSafeEqual } from "node:crypto";
import type { TransactionHandle } from "../../db/transaction";
import { ServiceError } from "../../http/service-error";

// Shared by the Postgres ports of the GCODE booking, money and session packages. Postgres only: on Oracle
// these calls still run the packages (src/server/db), which stay the reference for every rule and message.
// The connection keeps the UTC time zone, so now() is right for both timestamp and timestamptz columns.

export type Tx = TransactionHandle;

export const invalid = (message: string) => new ServiceError(400, message);
export const forbidden = (message: string) => new ServiceError(403, message);
export const missing = (message = "Booking not found") => new ServiceError(404, message);
export const conflict = (message: string) => new ServiceError(409, message);

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const FEE_PCT = 15;
export const PAY_MINUTES = 15;
export const ANSWER_HOURS = 24;
export const HOLD_DAYS = 7;
export const RATE_WINDOW_DAYS = 14;
export const EARLY_MIN = 10;
export const LATE_MIN = 15;

/** An instant as the API writes it: UTC to the second. */
export const iso = (d: Date | null): string | null => (d === null ? null : `${d.toISOString().slice(0, 19)}Z`);

/** Booking, service and row ids from a path or a body: anything that cannot be one is simply not found. */
export function toId(text: string, message = "Not found"): number {
  if (!/^[0-9]{1,15}$/.test(text)) throw missing(message);
  return Number(text);
}

export type Body = Record<string, unknown>;

export function parseJson(payload: string | undefined): Body {
  let value: unknown;
  try {
    value = JSON.parse(payload ?? "");
  } catch {
    throw invalid("The request body is not valid JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid("The request body is not valid JSON");
  return value as Body;
}

/** A body field as PL/SQL's get_string read it: empty is null. */
export function text(o: Body, key: string): string | null {
  const v = o[key];
  if (typeof v === "string") return v || null;
  return typeof v === "number" || typeof v === "boolean" ? String(v) : null;
}

export function num(o: Body, key: string): number | null {
  const v = o[key];
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** Oracle's TRIM: spaces only, and nothing left is null. */
export const trim = (v: string | null): string | null => (v === null ? null : v.replace(/^ +| +$/g, "") || null);

export const length = (v: string | null): number => (v === null ? 0 : [...v].length);

/** "2026-10-19T04:30:00Z" or with an offset; no fractions. Null stays null, anything else throws. */
export function parseStart(value: string | null): Date | null {
  if (value === null) return null;
  const ok = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/.test(value);
  const ms = ok ? Date.parse(value) : NaN;
  if (Number.isNaN(ms)) throw new Error("not an ISO time");
  return new Date(ms);
}

export interface Booking {
  id: number;
  requester_id: string;
  expert_id: string;
  service_id: number | null;
  service_title: string;
  duration_min: number;
  price_minor: number;
  fee_pct: number;
  start_at: Date;
  end_at: Date;
  status: string;
  note: string | null;
  expires_at: Date | null;
  cancelled_by: string | null;
  reason: string | null;
  reason_note: string | null;
  outcome: string | null;
  call_slug: string | null;
  completed_at: Date | null;
  created_at: Date;
  extended_min: number;
  cancel_kept_minor: number | null;
  cancel_provider_pct: number | null;
  meeting_provider: string | null;
  meeting_room: string | null;
  meeting_url: string | null;
}

export const BOOKING_COLUMNS = [
  "id", "service_id", "service_title", "duration_min", "price_minor", "fee_pct", "start_at", "end_at", "status", "note", "expires_at",
  "cancelled_by", "reason", "reason_note", "outcome", "call_slug", "completed_at", "created_at", "extended_min", "cancel_kept_minor",
  "cancel_provider_pct", "meeting_provider", "meeting_room", "meeting_url",
]
  .map((c) => `b.${c}`)
  .concat("b.requester_id::text AS requester_id", "b.expert_id::text AS expert_id")
  .join(", ");

export async function findBooking(db: Tx, id: number, lock = false): Promise<Booking | null> {
  return db.queryOne<Booking & Record<string, unknown>>(
    `SELECT ${BOOKING_COLUMNS} FROM gcode_bookings b WHERE b.id = :id${lock ? " FOR UPDATE" : ""}`,
    { id },
  );
}

export const isParty = (b: Booking, userId: string) => b.requester_id === userId || b.expert_id === userId;

/** A booking that is not yours looks the same as one that does not exist. */
export async function lockParty(db: Tx, id: number, userId: string): Promise<Booking> {
  const b = await findBooking(db, id, true);
  if (!b || !isParty(b, userId)) throw missing();
  return b;
}

/** Two bookings for one expert cannot be made at the same moment. */
export async function lockExpert(db: Tx, expertId: string): Promise<void> {
  const row = await db.queryOne("SELECT 1 AS found FROM gcode_profiles WHERE user_id = :expertId::numeric FOR UPDATE", { expertId });
  if (!row) throw new Error("expert has no profile");
}

export async function count(db: Tx, sql: string, binds: Record<string, string | number | Date | null>): Promise<number> {
  const row = await db.queryOne<{ n: number }>(sql, binds);
  return Number(row?.n ?? 0);
}

/** A setting kept in GCODE_APP_SECRETS that is not a secret (gateway, meeting provider, site address). */
export async function setting(db: Tx, name: string): Promise<string | null> {
  const row = await db.queryOne<{ v: string | null }>("SELECT max(secret_value) AS v FROM gcode_app_secrets WHERE secret_name = :name", { name });
  return row?.v ?? null;
}

/** The server-to-server routes: the key lives in the environment of the one process that sends and checks it. */
export function checkServerKey(name: "PAYMENT_SERVER_KEY" | "MEETING_SERVER_KEY", given: string | undefined): void {
  const key = process.env[name] ?? "";
  const min = name === "PAYMENT_SERVER_KEY" ? 16 : 1;
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(key);
  if (key.length < min || a.length !== b.length || !timingSafeEqual(a, b)) throw forbidden("Not allowed");
}
