import { ServiceError } from "../../http/service-error";
import { createSlotsRepository, type SlotsRepository } from "../slots/slots.repository";
import { firstSlot, isBookable, isoSeconds } from "../slots/slots.rules";
import type { ExpertSchedule } from "../slots/slots.schemas";
import { toCard, toReview } from "./directory.mapper";
import { createDirectoryRepository, type DirectoryRepository, type PersonRow } from "./directory.repository";
import type {
  DirectoryFilters,
  DirectoryList,
  DirectoryParams,
  ExpertCard,
  ExpertPage,
  GuestDirectoryList,
  GuestExpertProfile,
  PublicExpert,
} from "./directory.schemas";
import { guestRef, secretsOf, toGuestCard, toGuestProfile } from "./guest.mapper";

const notFound = () => new ServiceError(404, "Expert not found");

export function createDirectoryService(
  repo: DirectoryRepository = createDirectoryRepository(),
  slots: SlotsRepository = createSlotsRepository(),
  now: () => number = Date.now,
) {
  /** Cards for a page of experts, loaded in batches rather than expert by expert. */
  async function cards(people: PersonRow[], at: number): Promise<{ card: ExpertCard; schedule: ExpertSchedule }[]> {
    const ids = people.map((p) => p.user_id);
    const [schedules, ratings, skills, domains, paid] = await Promise.all([
      slots.schedules(ids),
      repo.ratings(ids),
      repo.skills(ids),
      repo.domains(ids),
      repo.withPaidService(ids),
    ]);
    const out: { card: ExpertCard; schedule: ExpertSchedule }[] = [];
    for (const p of people) {
      const schedule = schedules.get(p.user_id)!;
      const rating = ratings.find((r) => r.user_id === p.user_id);
      const card = toCard(
        p,
        {
          schedule,
          slug: p.public_slug ?? (await repo.slugFor(p.user_id))!,
          skills: skills.filter((s) => s.user_id === p.user_id).map((s) => s.name),
          domains: domains.filter((d) => d.user_id === p.user_id).map((d) => d.name),
          rating: rating && { average: rating.rating_avg, count: rating.rating_count },
          hasPaidService: paid.has(p.user_id),
        },
        at,
      );
      out.push({ card, schedule });
    }
    return out;
  }

  async function search(f: DirectoryParams): Promise<DirectoryList> {
    await repo.gate(null);
    const found = await repo.search(f);
    const page = await cards(found.slice(0, f.limit), now());
    return {
      items: page.map((c) => c.card),
      hasMore: found.length > f.limit,
      total: found[0]?.tot ?? 0,
      bookable: found[0]?.nbook ?? 0,
      paymentsEnabled: await repo.paymentsEnabled(),
    };
  }

  /** One expert with every bookable service. Unpublished looks the same as missing. */
  async function expert(userId: string): Promise<ExpertPage> {
    await repo.gate(userId);
    const person = await repo.person(userId);
    if (!person) throw notFound();
    const at = now();
    const [{ card, schedule }] = await cards([person], at);
    const offered = isBookable(schedule)
      ? schedule.services.filter((s) => s.rateMinor !== null && (s.rateMinor === 0 || schedule.canTakePaid) && s.hours.size > 0)
      : [];
    const services = offered.map((s) => {
      const next = firstSlot(schedule, s, null, 45, at);
      return {
        id: s.id,
        title: s.title,
        description: s.description,
        durationMin: s.durationMin,
        bufferMin: s.bufferMin,
        priceMinor: s.rateMinor!,
        nextSlotAt: next === null ? null : isoSeconds(next),
      };
    });
    return { ...card, services, paymentsEnabled: await repo.paymentsEnabled() };
  }

  /** The page anyone can open: /experts/<slug>. */
  async function publicProfile(slug: string): Promise<PublicExpert> {
    const userId = await repo.ownerOfSlug(slug);
    if (!userId) throw notFound();
    const page = await expert(userId);
    const [pitch, career, education, allSkills, reviews] = await Promise.all([
      repo.pitch(userId),
      repo.career(userId),
      repo.education(userId),
      repo.skills([userId]),
      page.rating ? repo.reviews(userId) : Promise.resolve([]),
    ]);
    return {
      ...page,
      pitch,
      ...(page.rating ? { reviews: reviews.map(toReview) } : {}),
      career: career.map((r) => ({ title: r.title, org: r.organisation, period: r.period_text, desc: r.description })),
      education: education.map((e) => ({ institution: e.institution, degree: e.degree, period: e.period_text })),
      // every skill, not the six a card shows
      skills: allSkills.map((s) => s.name),
    };
  }

  /** Who a preview reference points at, among experts on show. */
  async function findByRef(ref: string): Promise<{ slug: string | null }> {
    const hit = /^[0-9a-f]{16}$/.test(ref) ? (await repo.listed()).find((r) => guestRef(r.user_id) === ref) : undefined;
    if (!hit) throw notFound();
    return { slug: hit.public_slug };
  }

  const thisYear = () => new Date(now()).getUTCFullYear();

  return {
    search,
    expert,
    publicProfile,

    async filters(): Promise<DirectoryFilters> {
      await repo.gate(null);
      const f = await repo.filterCounts();
      return {
        expertise: f.domains,
        locations: f.locations,
        services: f.services,
        maxPriceMinor: f.maxPriceMinor,
        paymentsEnabled: await repo.paymentsEnabled(),
      };
    },

    async guestSearch(f: DirectoryParams): Promise<GuestDirectoryList> {
      const list = await search(f);
      const items = await Promise.all(
        list.items.map(async (card) => toGuestCard(card, secretsOf(await repo.career(card.userId), card.headline, thisYear()))),
      );
      return { ...list, items, hasMore: list.hasMore && f.offset + f.limit < 36 };
    },

    async guestProfile(ref: string): Promise<GuestExpertProfile> {
      const { slug } = await findByRef(ref);
      if (!slug) throw notFound();
      const full = await publicProfile(slug);
      const [career, education] = await Promise.all([repo.career(full.userId), repo.education(full.userId)]);
      return toGuestProfile(full, career, education, thisYear());
    },

    /** For someone who has signed in: the profile page behind the preview they came from. */
    refSlug: findByRef,
  };
}

export const directoryService = createDirectoryService();
