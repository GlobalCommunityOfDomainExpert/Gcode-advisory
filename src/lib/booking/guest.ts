import type { ExpertCard, GuestExpertCard, GuestExpertProfile, PublicExpert } from "./types";

/** Everything a signed-out visitor does leads here, and then back to the directory. */
export const GUEST_SIGN_IN = "/sign-in?redirect=%2Fdirectory";

/** A guest sees 12 experts a page and only the first three pages (the database enforces the same). */
export const GUEST_PAGE_SIZE = 12;
export const GUEST_MAX_PAGES = 3;

/** Words shown (blurred) where the real headline and place would be. They are the same for everyone: nothing real is in them. */
export const PLACEHOLDER = { headline: "Headline of the expert’s profile", location: "City, Country" } as const;

/**
 * A guest card in the shape of a real one, so the real card component draws it. The database already removed everything private;
 * what is left is what the card may show, with the initials standing in for the name and the real photo (the card blurs placeholders for the headline and place).
 */
export function guestAsCard(g: GuestExpertCard): ExpertCard {
  return {
    userId: g.ref,
    slug: g.ref,
    name: g.initials,
    photoUrl: g.photoUrl ?? null,
    headline: null,
    location: null,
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

/** A few made-up lines for the parts that sit behind the sign-in, so the page keeps its real shape. They are blurred and say nothing. */
const FAKE_ROLE = { title: "Role title here", org: "Organisation name", period: "2019 – 2023", desc: "A few lines about the work done in this role and what came out of it for the people involved." };
const FAKE_SCHOOL = { institution: "Institution name", degree: "Degree or programme", period: "2012 – 2016" };

/** The guest preview in the shape of a real public profile, so the real profile component draws it. */
export function guestAsPublic(p: GuestExpertProfile): PublicExpert {
  return {
    ...guestAsCard(p),
    // the longer teaser the page is allowed to show
    bio: p.teaser ?? null,
    pitch: null,
    services: p.services.map((s, i) => ({ id: i, title: s.title, description: null, durationMin: s.durationMin, bufferMin: 0, priceMinor: s.priceMinor, nextSlotAt: p.nextSlotAt ?? null })),
    paymentsEnabled: p.paymentsEnabled,
    career: Array.from({ length: Math.max(1, Math.min(p.careerCount, 3)) }, () => ({ ...FAKE_ROLE })),
    education: Array.from({ length: Math.max(1, Math.min(p.educationCount, 2)) }, () => ({ ...FAKE_SCHOOL })),
  };
}
