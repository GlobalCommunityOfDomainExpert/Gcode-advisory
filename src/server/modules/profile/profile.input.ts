import { ServiceError } from "../../http/service-error";

// How GCODE_PROFILE_API read its JSON bodies, so the same input is accepted and refused with the same words.

export type Body = Record<string, unknown>;

export const bad = (message: string): ServiceError => new ServiceError(400, message);

export const isObject = (v: unknown): v is Body => typeof v === "object" && v !== null && !Array.isArray(v);

export const has = (o: Body, key: string) => Object.prototype.hasOwnProperty.call(o, key);

/** Trimmed text of a key, or null (missing, null or blank: Oracle keeps no empty strings). */
export function str(o: Body, key: string, max: number): string | null {
  const v = o[key];
  if (v === undefined || v === null) return null;
  if (typeof v === "object") throw bad(`${key} must be text`);
  const text = String(v).trim();
  if ([...text].length > max) throw bad(`${key} is too long`);
  return text || null;
}

/** The array under a key, or null when the key is not there (leave that list alone). */
export function list(o: Body, key: string, max: number, tooMany: string): unknown[] | null {
  const v = o[key];
  if (!Array.isArray(v)) return null;
  if (v.length > max) throw bad(tooMany);
  return v;
}

export function item(v: unknown): Body {
  if (!isObject(v)) throw bad("Each entry must be an object");
  return v;
}

export function minutes(value: unknown): number {
  const m = typeof value === "string" ? /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(value) : null;
  if (!m) throw bad("Time must be HH:MM");
  return Number(m[1]) * 60 + Number(m[2]);
}

export function day(value: string | null): string | null {
  if (value === null) return null;
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!at || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== value) throw bad("Dates must be YYYY-MM-DD");
  return value;
}
