import type { ExpertCard, GuestExpertCard, GuestExpertProfile, PublicExpert } from "./types";

/** A guest sees one page of experts; the rest of the list is for members. */
export const GUEST_PAGE_SIZE = 12;

/** Sign-in or sign-up that comes back to `returnTo` (a path in this app). */
export function guestAuthHref(page: "sign-in" | "sign-up", returnTo: string): string {
  return `/${page}?redirect=${encodeURIComponent(returnTo)}`;
}

/**
 * Sign-in and sign-up links that bring the visitor back to the expert they were looking at. With `book` (they pressed a Book
 * button) they land in the booking steps, on the chosen service when there is one.
 */
export function guestReturnHref(page: "sign-in" | "sign-up", ref: string, book?: { service?: string }): string {
  const query = new URLSearchParams(book ? { book: "1", ...(book.service ? { service: book.service } : {}) } : {}).toString();
  return guestAuthHref(page, `/directory/preview/${ref}/continue${query ? `?${query}` : ""}`);
}

/** Where the navbar's Sign in / Register should come back to, from the public page the visitor is on. */
export function guestReturnPath(pathname: string, search: string): string {
  if (/^\/directory\/preview\/[0-9a-f]{16}$/.test(pathname)) return `${pathname}/continue`;
  return pathname === "/directory" || pathname.startsWith("/experts/") ? `${pathname}${search}` : "/dashboard";
}

/** What stands where the headline would be: a headline names the current title and company, so a guest gets the expertise instead. */
export function guestHeadline(domains: string[]): string {
  return domains.slice(0, 3).join(" · ") || "Domain expert";
}

/**
 * A guest card in the shape of a real one, so the real card component draws it. The database already removed what is held back;
 * what is left is what the card may show.
 */
export function guestAsCard(g: GuestExpertCard): ExpertCard {
  return {
    userId: g.ref,
    slug: g.ref,
    name: g.name ?? g.initials,
    photoUrl: g.photoUrl ?? null,
    headline: guestHeadline(g.domains),
    location: g.location ?? null,
    bio: g.teaser ?? null,
    bookable: g.bookable,
    engagement: g.engagement ?? null,
    status: g.status,
    skills: g.skills,
    domains: g.domains,
    fromPriceMinor: g.fromPriceMinor,
    nextSlotAt: g.nextSlotAt ?? null,
    rating: g.rating,
  };
}

/** The guest preview in the shape of a real public profile, so the real profile component draws it. */
export function guestAsPublic(p: GuestExpertProfile): PublicExpert {
  return {
    ...guestAsCard(p),
    bio: p.bio ?? p.teaser ?? null,
    pitch: p.pitch ?? null,
    services: p.services.map((s, i) => ({ id: i, title: s.title, description: null, durationMin: s.durationMin, bufferMin: 0, priceMinor: s.priceMinor, nextSlotAt: p.nextSlotAt ?? null })),
    paymentsEnabled: p.paymentsEnabled,
    career: p.career ?? [],
    education: p.education ?? [],
  };
}
