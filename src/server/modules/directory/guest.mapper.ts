import { createHash } from "node:crypto";
import type { CareerRow, EducationRow } from "./directory.repository";
import type { ExpertCard, GuestExpertCard, GuestExpertProfile, PublicExpert } from "./directory.schemas";

// What a signed-out visitor may see (GCODE_DIRECTORY_GUEST_API): no user id or slug, and nothing that gives the
// current role away, wherever it was typed.

/** Opaque one-way id of a preview link. Must stay as it is: shared links carry it. */
export const guestRef = (userId: string) => createHash("sha256").update(`${userId}:guest-v1`).digest("hex").slice(0, 16);

export function initials(name: string): string {
  const letters = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => `${w[0].toUpperCase()}.`)
    .join("");
  return letters || "?";
}

/** The year a role ended, only when that is certain and in an earlier year; null = treat as current. */
export function endedIn(period: string | null, thisYear: number): number | null {
  const v = period?.trim().toLowerCase();
  if (!v || /(present|current|now|today|date|ongoing|onward)/.test(v)) return null;
  if (!/(19|20)[0-9]{2}.*(-|–|—| to |until|till).*(19|20)[0-9]{2}[ .)]*$/.test(v)) return null;
  const year = Number(/((19|20)[0-9]{2})[ .)]*$/.exec(v)?.[1]);
  return year < thisYear ? year : null;
}

/** "Acme Technologies Pvt Ltd" -> "acme" */
export function orgKey(org: string): string {
  const v = org.trim().toLowerCase();
  const k = v.replace(/([ ,.]+(pvt|private|ltd|limited|inc|llc|llp|corp|corporation|gmbh|technologies|technology|solutions|labs|group))+[ .]*$/, "").trim();
  return k.length >= 3 ? k : v;
}

/** The ids of the roles that are held back: every current one (else the latest), and any other at the same place. */
export function lockedRoles(career: CareerRow[], thisYear: number): Set<number> {
  const ended = (r: CareerRow) => endedIn(r.period_text, thisYear);
  let held = career.filter((r) => ended(r) === null);
  if (!held.length && career.length) held = [career.reduce((a, b) => (ended(b)! > ended(a)! ? b : a))];
  const keys = new Set(held.flatMap((r) => (r.organisation ? [orgKey(r.organisation)] : [])));
  return new Set([...held, ...career.filter((r) => r.organisation && keys.has(orgKey(r.organisation)))].map((r) => r.id));
}

/** The words that would give the current role away. */
export function secretsOf(career: CareerRow[], headline: string | null, thisYear: number): string[] {
  const locked = lockedRoles(career, thisYear);
  const out: string[] = [];
  const add = (word: string | null | undefined) => {
    const w = word?.trim();
    if (w && w.length >= 3 && out.length < 200) out.push(w.slice(0, 200));
  };
  for (const r of career) {
    if (!locked.has(r.id)) continue;
    add(r.organisation);
    add(r.organisation ? orgKey(r.organisation) : null);
    // a one-word title ("Engineer", "Founder") would take ordinary words out of the text
    if (r.title.trim().includes(" ")) add(r.title);
  }
  // "VP Engineering at Acme" in the headline
  add(headline ? /( at | @ ?)([^|,;]+)/i.exec(headline)?.[2] : null);
  return out;
}

export function scrub(text: string, secrets: string[]): string;
export function scrub(text: string | null, secrets: string[]): string | null;
export function scrub(text: string | null, secrets: string[]): string | null {
  if (text === null) return null;
  let v = text
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, "[hidden]")
    .replace(/(https?:\/\/|www\.)\S+/giu, "[hidden]")
    .replace(/[\p{L}\p{N}.-]+\.\p{L}{2,}\/\S*/gu, "[hidden]")
    .replace(/\+?[0-9]([ ()-]?[0-9]){9,}/g, "[hidden]");
  for (const word of secrets) {
    const pattern = word.replace(/[\][.^$*+?(){}|\\]/g, "\\$&");
    v = v.replace(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "giu"), "[hidden]");
  }
  return v;
}

/** The fields of a card that are safe to show, shared by the list and the preview page. */
export function toGuestCard(card: ExpertCard, secrets: string[]): GuestExpertCard {
  const out: GuestExpertCard = {
    ref: guestRef(card.userId),
    name: card.name,
    initials: initials(card.name),
    bookable: card.bookable,
    status: card.status,
    skills: card.skills,
    domains: card.domains,
  };
  if (card.photoUrl !== null) out.photoUrl = card.photoUrl;
  if (card.location !== null) out.location = scrub(card.location, secrets);
  if (card.engagement !== null) out.engagement = card.engagement;
  if (card.fromPriceMinor !== undefined) out.fromPriceMinor = card.fromPriceMinor;
  if (card.nextSlotAt) out.nextSlotAt = card.nextSlotAt;
  if (card.rating) out.rating = card.rating;
  if (card.bio !== null) {
    const bio = Array.from(scrub(card.bio, secrets));
    out.teaser = bio.length > 120 ? `${bio.slice(0, 120).join("").replace(/[ ,.;:-]+$/, "")}...` : bio.join("");
  }
  return out;
}

export function toGuestProfile(full: PublicExpert, career: CareerRow[], education: EducationRow[], thisYear: number): GuestExpertProfile {
  const secrets = secretsOf(career, full.headline, thisYear);
  const locked = lockedRoles(career, thisYear);
  const out: GuestExpertProfile = {
    ...toGuestCard(full, secrets),
    services: full.services.map((s) => ({ title: scrub(s.title, secrets), durationMin: s.durationMin, priceMinor: s.priceMinor })),
    career: career
      .filter((r) => !locked.has(r.id))
      .map((r) => ({ title: scrub(r.title, secrets), org: r.organisation, period: r.period_text, desc: scrub(r.description, secrets) })),
    // only the year it started, so the page can say "since 2021"
    lockedRoles: career
      .filter((r) => locked.has(r.id))
      .map((r) => {
        const since = /(19|20)[0-9]{2}/.exec(r.period_text ?? "")?.[0];
        return since ? { since } : {};
      }),
    education: education.map((e) => ({ institution: scrub(e.institution, secrets), degree: scrub(e.degree, secrets), period: e.period_text })),
    careerCount: career.length,
    educationCount: education.length,
    reviewCount: full.reviews?.length ?? 0,
    paymentsEnabled: full.paymentsEnabled,
  };
  if (full.bio !== null) out.bio = scrub(full.bio, secrets);
  if (full.pitch !== null) out.pitch = scrub(full.pitch, secrets);
  return out;
}
