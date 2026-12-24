import { isEmail } from "@/lib/auth/validators";
import { emptyProfile, stepsOf, subcategoryOf } from "./config";
import { fieldsFor, PICK_LISTS, type FieldDef } from "./fields";
import { BUFFERS, DURATIONS, SERVICE_TYPES, TIME_OPTS } from "./options";
import { isSubcategoryOf } from "./subcategories";
import {
  DAY_KEYS,
  type ContactItem,
  type DayOff,
  type FileKind,
  type FileRef,
  type ProfileDoc,
  type ProfileLists,
  type ProfileRole,
  type SectionId,
  type Service,
} from "./types";

/**
 * Validation for every profile write. The BFF runs it on each request (the browser's checks are only hints), and
 * `normalizeDoc` runs it on what the backend returns so a bad row can never break the page.
 */

export interface SectionPatch {
  fields?: Record<string, string>;
  lists?: Partial<ProfileLists>;
  services?: Service[];
  daysOff?: DayOff[];
}

export type ParseResult = { ok: true; patch: SectionPatch } | { ok: false; error: string };

const bad = (error: string): ParseResult => ({ ok: false, error });

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Trimmed text with control characters removed. Newlines survive in multi-line fields. */
function text(value: unknown, max: number, multiline = false): string | null {
  if (typeof value !== "string") return value === undefined || value === null ? "" : null;
  const cleaned = value.replace(multiline ? /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, "").trim();
  return cleaned.length <= max ? cleaned : null;
}

/** http(s) URLs only. "example.com" becomes "https://example.com". javascript:, data: and the rest are refused. */
function url(value: unknown): string | null {
  const raw = text(value, 300);
  if (raw === null) return null;
  if (raw === "") return "";
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(candidate);
    return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") ? u.toString() : null;
  } catch {
    return null;
  }
}

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** Service provider or community member. The old paid / free values are read as provider. */
function participation(value: unknown): string | null {
  const v = oneOf(value, ["provider", "community", "paid", "free"]);
  return v === "paid" || v === "free" ? "provider" : v;
}

function oneOf(value: unknown, allowed: string[]): string | null {
  if (value === undefined || value === null || value === "") return "";
  return typeof value === "string" && allowed.includes(value) ? value : null;
}

function stringList(value: unknown, max: number, itemMax: number, allowed?: string[]): string[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const out: string[] = [];
  for (const item of value) {
    const t = text(item, itemMax);
    if (!t) return null;
    if (allowed && !allowed.includes(t)) return null;
    if (!out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out;
}

function rowsOf<T>(value: unknown, max: number, parse: (row: Obj) => T | null, isBlank: (row: T) => boolean): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const out: T[] = [];
  for (const raw of value) {
    if (!isObj(raw)) return null;
    const row = parse(raw);
    if (!row) return null;
    if (!isBlank(row)) out.push(row);
  }
  return out;
}

const blank = (row: object) => Object.values(row).every((v) => String(v).trim() === "");

function parseService(raw: Obj): Service | null {
  const type = oneOf(raw.type, SERVICE_TYPES);
  const contribution = text(raw.contribution, 500, true);
  const duration = oneOf(raw.duration, DURATIONS);
  const buffer = oneOf(raw.buffer, BUFFERS);
  const rateRaw = typeof raw.rate === "number" ? String(raw.rate) : raw.rate;
  const rate = typeof rateRaw === "string" ? rateRaw.trim() : rateRaw === undefined || rateRaw === null ? "" : null;
  if (type === null || contribution === null || !duration || !buffer || rate === null) return null;
  if (rate !== "" && !(/^\d{1,6}$/.test(rate) && Number(rate) <= 100_000)) return null;
  const mode = raw.mode === "until" ? "until" : "rolling";
  // Oracle has no empty string, so a backend may send null for "not set".
  const from = raw.from == null || raw.from === "" ? "" : isDate(raw.from) ? raw.from : null;
  const to = raw.to == null || raw.to === "" ? "" : isDate(raw.to) ? raw.to : null;
  if (from === null || to === null || (from && to && to < from)) return null;
  if (!isObj(raw.days)) return null;
  const days = {} as Service["days"];
  for (const k of DAY_KEYS) {
    const d = raw.days[k];
    if (!isObj(d)) return null;
    const s = typeof d.s === "string" ? d.s : "";
    const e = typeof d.e === "string" ? d.e : "";
    if (!TIME_OPTS.includes(s) || !TIME_OPTS.includes(e)) return null;
    if (d.on === true && e <= s) return null;
    days[k] = { on: d.on === true, s, e };
  }
  return { type, contribution, duration, buffer, rate: String(rate === "" ? "" : Number(rate)), mode, from, to, days };
}

function parseDaysOff(value: unknown): DayOff[] | null {
  if (!Array.isArray(value) || value.length > 50) return null;
  const out: DayOff[] = [];
  for (const raw of value) {
    if (!isObj(raw) || !isDate(raw.from) || !isDate(raw.to) || raw.to < raw.from) return null;
    out.push({ from: raw.from, to: raw.to });
  }
  return out;
}

/** One scalar value against its field definition; null = not valid. */
function scalar(def: FieldDef, value: unknown): string | null {
  const max = def.max ?? 150;
  switch (def.kind) {
    case "url": {
      const u = url(value);
      return u && def.key === "linkedin" && !/(^|\.)linkedin\.com$/i.test(new URL(u).hostname) ? null : u;
    }
    case "number": {
      const t = typeof value === "number" ? String(value) : text(value, max);
      return t === "" || (t !== null && /^\d+$/.test(t)) ? t : null;
    }
    case "email": {
      const e = text(value, max)?.toLowerCase();
      return e === undefined || (e !== "" && !isEmail(e)) ? null : e;
    }
    case "tel": {
      const p = text(value, max);
      return p === null || (p !== "" && !/^[+\d][\d\s()-]{5,19}$/.test(p)) ? null : p;
    }
    case "select":
      return oneOf(value, [...(def.options ?? [])]);
    case "check":
      return oneOf(value, ["yes"]);
    default:
      return text(value, max, def.kind === "area");
  }
}

/** The field table's keys on this step, taken from the body. Missing keys are left out of the patch, not blanked. */
function parseFields(defs: FieldDef[], body: Obj): { fields: Record<string, string>; lists: Partial<ProfileLists> } | string {
  const fields: Record<string, string> = {};
  const lists: Record<string, string[]> = {};
  for (const def of defs) {
    if (def.kind === "file" || !(def.key in body)) continue;
    if (def.kind === "chips") {
      const picked =
        def.key === "skills" ? stringList(body[def.key], 30, 40) : stringList(body[def.key], 30, 60, [...(def.options ?? [])]);
      if (!picked) return def.key === "skills" ? "Skills must be short text, up to 30 of them." : `${def.label}: choose from the list.`;
      lists[def.key] = picked;
      continue;
    }
    const value = scalar(def, body[def.key]);
    if (value === null) return `${def.label} is not valid.`;
    if (value === "" && def.key === "fullName") return "Full name can’t be empty.";
    fields[def.key] = value;
  }
  return { fields, lists: lists as Partial<ProfileLists> };
}

export function parseSection(role: ProfileRole, subcategory: string, section: SectionId, body: unknown): ParseResult {
  if (!isObj(body)) return bad("Invalid request.");
  // Basic info may change the subcategory, which decides which fields and steps follow.
  const picked = section === "basic" && "subcategory" in body ? oneOfSubcategory(role, body.subcategory) : subcategory;
  if (picked === null) return bad("Choose a subcategory from the list.");
  if (!stepsOf({ ...emptyProfile(role, ""), fields: { subcategory: picked } }).some((s) => s.id === section)) return bad("That section isn’t part of your profile.");

  switch (section) {
    default: {
      const parsed = parseFields(fieldsFor(role, picked, section), body);
      if (typeof parsed === "string") return bad(parsed);
      if (section === "basic") {
        if ("subcategory" in body) parsed.fields.subcategory = picked;
        if ("subcategoryOther" in body) {
          const other = text(body.subcategoryOther, 100);
          if (other === null) return bad("Please keep that shorter.");
          parsed.fields.subcategoryOther = other;
        }
      }
      if (section === "expertise" && "engagement" in body) {
        const e = participation(body.engagement);
        if (e === null) return bad("Participation is not valid.");
        parsed.fields.engagement = e;
      }
      return { ok: true, patch: parsed };
    }
    case "journey": {
      const lists: Partial<ProfileLists> = {};
      if ("career" in body) {
        const rows = rowsOf(
          body.career,
          20,
          (r) => {
            const title = text(r.title, 120), org = text(r.org, 120), period = text(r.period, 60), desc = text(r.desc, 500, true);
            return title === null || org === null || period === null || desc === null ? null : { title, org, period, desc };
          },
          blank,
        );
        if (!rows) return bad("Check the career entries (text is too long or malformed).");
        lists.career = rows;
      }
      if ("education" in body) {
        const rows = rowsOf(
          body.education,
          20,
          (r) => {
            const institution = text(r.institution, 150), degree = text(r.degree, 120), period = text(r.period, 60);
            return institution === null || degree === null || period === null ? null : { institution, degree, period };
          },
          blank,
        );
        if (!rows) return bad("Check the education entries (text is too long or malformed).");
        lists.education = rows;
      }
      return { ok: true, patch: { lists } };
    }
    case "projects": {
      const rows = rowsOf(
        body.projects,
        20,
        (r) => {
          const title = text(r.title, 120), desc = text(r.desc, 500, true), link = url(r.link);
          return title === null || desc === null || link === null ? null : { title, desc, link };
        },
        blank,
      );
      return rows ? { ok: true, patch: { lists: { projects: rows } } } : bad("Check the projects: links must be web addresses.");
    }
    case "team": {
      const rows = rowsOf<ContactItem>(
        body.contacts,
        10,
        (r) => {
          const name = text(r.name, 100), role2 = text(r.role, 100), email = text(r.email, 254), phone = text(r.phone, 20);
          if (name === null || role2 === null || email === null || phone === null) return null;
          if (email !== "" && !isEmail(email.toLowerCase())) return null;
          if (phone !== "" && !/^[+\d][\d\s()-]{5,19}$/.test(phone)) return null;
          return { name, role: role2, email: email.toLowerCase(), phone };
        },
        blank,
      );
      return rows ? { ok: true, patch: { lists: { contacts: rows } } } : bad("Check the contacts: email or phone looks invalid.");
    }
    case "services": {
      const patch: SectionPatch = {};
      if ("engagement" in body) {
        const e = participation(body.engagement);
        if (e === null) return bad("Participation is not valid.");
        patch.fields = { engagement: e };
      }
      if ("services" in body) {
        if (!Array.isArray(body.services) || body.services.length > 10) return bad("You can add up to 10 services.");
        const services: Service[] = [];
        for (const raw of body.services) {
          const s = isObj(raw) ? parseService(raw) : null;
          if (!s) return bad("Check the services: a rate, hours or date looks invalid.");
          services.push(s);
        }
        patch.services = services;
      }
      if ("daysOff" in body) {
        const d = parseDaysOff(body.daysOff);
        if (!d) return bad("Check the days off: dates must be valid and in order.");
        patch.daysOff = d;
      }
      return { ok: true, patch };
    }
  }
}

const oneOfSubcategory = (role: ProfileRole, value: unknown) => (value === "" ? "" : typeof value === "string" && isSubcategoryOf(role, value) ? value : null);

export function applyPatch(doc: ProfileDoc, patch: SectionPatch): ProfileDoc {
  return {
    ...doc,
    fields: { ...doc.fields, ...patch.fields },
    lists: { ...doc.lists, ...patch.lists },
    services: patch.services ?? doc.services,
    daysOff: patch.daysOff ?? doc.daysOff,
  };
}

const FILE_KINDS_BY_ROLE: Record<ProfileRole, FileKind[]> = {
  expert: ["photo", "credential"],
  intern: ["photo", "resume"],
  startup: ["photo", "logo", "deck", "proof"],
  institute: ["photo", "logo", "banner", "brochure", "proof"],
  investor: ["photo", "logo", "proof"],
};
export const fileKindsFor = (role: ProfileRole) => FILE_KINDS_BY_ROLE[role];

/**
 * Turns whatever the backend returned into a well-formed document. Anything missing or malformed falls back to empty,
 * so the page renders and the completion check still holds.
 */
export function normalizeDoc(raw: unknown, role: ProfileRole, fallbackName: string): ProfileDoc {
  const base = emptyProfile(role, fallbackName);
  if (!isObj(raw)) return base;

  const fields: Record<string, string> = { ...base.fields };
  if (isObj(raw.fields)) for (const [k, v] of Object.entries(raw.fields)) if (typeof v === "string" && k.length < 40) fields[k] = v.slice(0, 1000);

  const lists = { ...base.lists };
  if (isObj(raw.lists)) {
    const l = raw.lists;
    for (const key of PICK_LISTS) lists[key] = stringList(l[key], 30, 60) ?? [];
    // Every row gets every key, in this order, defaulting to "": a backend that stores NULL for a blank cell (Oracle
    // does) would otherwise drop the key, and the "first value" completion check would read the wrong column.
    const ROW_KEYS = { career: ["title", "org", "period", "desc"], education: ["institution", "degree", "period"], projects: ["title", "desc", "link"], contacts: ["name", "role", "email", "phone"] } as const;
    for (const key of ["career", "education", "projects", "contacts"] as const) {
      const arr = Array.isArray(l[key]) ? (l[key] as unknown[]) : [];
      lists[key] = arr
        .filter(isObj)
        .slice(0, 20)
        .map((r) => Object.fromEntries(ROW_KEYS[key].map((k) => [k, typeof r[k] === "string" ? (r[k] as string).slice(0, 500) : ""]))) as never;
    }
  }

  const services: Service[] = [];
  if (Array.isArray(raw.services)) for (const s of raw.services.slice(0, 10)) if (isObj(s)) { const p = parseService(s); if (p) services.push(p); }

  const files: ProfileDoc["files"] = {};
  if (isObj(raw.files)) {
    for (const kind of FILE_KINDS_BY_ROLE[role]) {
      const f = raw.files[kind];
      if (isObj(f) && typeof f.name === "string" && typeof f.url === "string") files[kind] = { name: f.name.slice(0, 200), url: f.url } satisfies FileRef;
    }
  }

  return {
    role,
    fields,
    lists,
    services,
    daysOff: parseDaysOff(raw.daysOff) ?? [],
    files,
    published: raw.published === true,
    verification: typeof raw.verification === "string" ? raw.verification : "",
    transferTo: typeof raw.transferTo === "string" ? raw.transferTo : "",
    publicSlug: typeof raw.publicSlug === "string" && /^[a-z0-9-]{1,60}$/.test(raw.publicSlug) ? raw.publicSlug : undefined,
    payoutSet: raw.payoutSet === true,
    paymentsEnabled: raw.paymentsEnabled === true,
  };
}

/** What the browser sends when it saves a tab: just that tab's keys, taken from the working copy. */
export function sectionBody(doc: ProfileDoc, section: SectionId): Record<string, unknown> {
  const f = doc.fields;
  switch (section) {
    case "journey":
      return { career: doc.lists.career, education: doc.lists.education };
    case "projects":
      return { projects: doc.lists.projects };
    case "team":
      return { contacts: doc.lists.contacts };
    case "services":
      return { engagement: f.engagement ?? "", services: doc.services, daysOff: doc.daysOff };
  }
  const body: Record<string, unknown> = {};
  for (const def of fieldsFor(doc.role, subcategoryOf(doc), section)) {
    if (def.kind === "file") continue;
    body[def.key] = def.kind === "chips" ? doc.lists[def.key as (typeof PICK_LISTS)[number]] : (f[def.key] ?? "");
  }
  if (section === "basic") Object.assign(body, { subcategory: f.subcategory ?? "", subcategoryOther: f.subcategoryOther ?? "" });
  if (section === "expertise") body.engagement = f.engagement ?? "";
  return body;
}
