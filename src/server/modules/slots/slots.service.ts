import { addDays, firstSlot, isoSeconds, slotsForDay, todayIst } from "./slots.rules";
import { createSlotsRepository, type SlotsRepository } from "./slots.repository";
import type { ExpertSchedule, ScheduledService, Slot } from "./slots.schemas";

export function createSlotsService(repo: SlotsRepository = createSlotsRepository(), now: () => number = Date.now) {
  /** A service that does not exist answers with empty lists, as the package did. */
  async function load(serviceId: string): Promise<{ e: ExpertSchedule; s: ScheduledService } | null> {
    const userId = await repo.expertOfService(serviceId);
    if (!userId) return null;
    const e = (await repo.schedules([userId])).get(userId);
    const s = e?.services.find((x) => String(x.id) === serviceId);
    return e && s ? { e, s } : null;
  }

  return {
    async slots(serviceId: string, onDay: string | null): Promise<Slot[]> {
      const found = await load(serviceId);
      if (!found) return [];
      const at = now();
      return slotsForDay(found.e, found.s, onDay ?? todayIst(at), at).map((start) => ({
        startAt: isoSeconds(start),
        endAt: isoSeconds(start + found.s.durationMin * 60_000),
      }));
    },

    /** Which days have open slots, for greying out the calendar. At most 62. */
    async days(serviceId: string, from: string | null, span: number): Promise<{ day: string; count: number }[]> {
      const found = await load(serviceId);
      const at = now();
      const start = from ?? todayIst(at);
      return Array.from({ length: Math.min(Math.max(span, 1), 62) }, (_, i) => {
        const day = addDays(start, i);
        return { day, count: found ? slotsForDay(found.e, found.s, day, at).length : 0 };
      });
    },

    /** The first three days with a slot, each with its first one: the "next available" chips. */
    async nextAvailable(serviceId: string, from: string | null): Promise<{ day: string; firstSlot: string }[]> {
      const found = await load(serviceId);
      if (!found) return [];
      const at = now();
      const today = todayIst(at);
      const start = from && from > today ? from : today;
      const out: { day: string; firstSlot: string }[] = [];
      for (let i = 0; i < 45 && out.length < 3; i++) {
        const day = addDays(start, i);
        const slot = firstSlot(found.e, found.s, day, 1, at);
        if (slot !== null) out.push({ day, firstSlot: isoSeconds(slot) });
      }
      return out;
    },
  };
}

export const slotsService = createSlotsService();
