import { describe, expect, it } from "vitest";
import { isBookable, isoSeconds, slotsForDay, todayIst } from "./slots.rules";
import type { ExpertSchedule, ScheduledService } from "./slots.schemas";

const NOW = Date.parse("2026-10-18T06:00:00Z"); // Sunday 11:30 IST
const MONDAY = "2026-10-19";

const service: ScheduledService = {
  id: 1, title: "Session", description: null, durationMin: 30, bufferMin: 15, rateMinor: 0,
  windowMode: "ROLLING", windowStart: null, windowEnd: null,
  hours: new Map([[1, { startMin: 600, endMin: 720 }]]), // Mondays 10:00-12:00 IST
};
const expert = (over: Partial<ExpertSchedule> = {}): ExpertSchedule => ({
  listedAsProvider: true, canTakePaid: false, services: [service], daysOff: [], busy: [], ...over,
});
const times = (e: ExpertSchedule, s = service, day = MONDAY) => slotsForDay(e, s, day, NOW).map(isoSeconds);

describe("slot rules", () => {
  it("steps by duration plus buffer, in IST", () => {
    expect(times(expert())).toEqual(["2026-10-19T04:30:00Z", "2026-10-19T05:15:00Z", "2026-10-19T06:00:00Z"]);
  });

  it("reads the calendar day in IST", () => {
    expect(todayIst(Date.parse("2026-10-18T20:00:00Z"))).toBe("2026-10-19");
  });

  it("keeps the buffer clear around a live booking", () => {
    const busy = [{ startMs: Date.parse("2026-10-19T05:15:00Z"), endMs: Date.parse("2026-10-19T05:45:00Z") }];
    expect(times(expert({ busy }))).toEqual(["2026-10-19T04:30:00Z", "2026-10-19T06:00:00Z"]);
  });

  it("offers nothing on a day off, in the past, past the horizon or outside the window", () => {
    expect(times(expert({ daysOff: [{ from: MONDAY, to: MONDAY }] }))).toEqual([]);
    expect(times(expert(), service, "2026-10-12")).toEqual([]);
    expect(times(expert(), service, "2027-01-04")).toEqual([]);
    expect(times(expert(), { ...service, windowMode: "UNTIL", windowStart: "2026-10-20" })).toEqual([]);
  });

  it("hides paid sessions until the expert can be paid", () => {
    const paid = { ...service, rateMinor: 50_000 };
    expect(isBookable(expert({ services: [paid] }))).toBe(false);
    expect(times(expert({ services: [paid], canTakePaid: true }), paid)).toHaveLength(3);
    // bookable through the free service, but the paid one still offers nothing
    expect(times(expert({ services: [service, paid] }), paid)).toEqual([]);
  });

  it("offers nothing for an expert who is not a listed provider", () => {
    expect(times(expert({ listedAsProvider: false }))).toEqual([]);
  });
});
