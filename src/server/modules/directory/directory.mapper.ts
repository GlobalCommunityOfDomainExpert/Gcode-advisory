import { isBookable, isoSeconds, nextSlot } from "../slots/slots.rules";
import type { ExpertSchedule } from "../slots/slots.schemas";
import type { PersonRow, ReviewRow } from "./directory.repository";
import type { ExpertCard, Review } from "./directory.schemas";

export interface CardFacts {
  schedule: ExpertSchedule;
  slug: string;
  skills: string[];
  domains: string[];
  rating?: { average: number; count: number };
  hasPaidService: boolean;
}

export function toCard(p: PersonRow, f: CardFacts, nowMs: number): ExpertCard {
  const bookable = isBookable(f.schedule);
  const paidSoon = !bookable && p.engagement === "PROVIDER" && !f.schedule.canTakePaid && f.hasPaidService;
  const card: ExpertCard = {
    userId: p.user_id,
    slug: f.slug,
    name: p.full_name,
    photoUrl: p.profile_photo_url,
    headline: p.headline,
    location: p.location,
    bio: p.short_bio,
    bookable,
    engagement: p.engagement,
    status: bookable ? "BOOKABLE" : paidSoon ? "PAID_SOON" : p.engagement === "COMMUNITY" ? "COMMUNITY" : "NO_SERVICE",
    skills: f.skills.slice(0, 6),
    domains: f.domains,
  };
  if (f.rating) card.rating = f.rating;
  if (bookable) {
    const prices = f.schedule.services.flatMap((s) => (s.rateMinor !== null && (s.rateMinor === 0 || f.schedule.canTakePaid) ? [s.rateMinor] : []));
    if (prices.length) card.fromPriceMinor = Math.min(...prices);
    const next = nextSlot(f.schedule, nowMs);
    card.nextSlotAt = next === null ? null : isoSeconds(next);
  }
  return card;
}

/** "Ana Maria Iyer" signs a review as "Ana I.". */
export function toReview(r: ReviewRow): Review {
  const words = r.full_name.split(" ").filter(Boolean);
  const first = words[0] ?? "";
  const last = words[words.length - 1];
  return {
    stars: r.stars,
    comment: r.comment_text,
    from: !last || last === first ? first : `${first} ${last[0]}.`,
    createdAt: r.created_at,
  };
}
