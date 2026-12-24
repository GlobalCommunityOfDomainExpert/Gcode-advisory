import { describe, expect, it, vi } from "vitest";

vi.mock("../../db/transaction", () => ({ standalone: vi.fn(), transaction: vi.fn(), within: vi.fn() }));

const { BOOKING_ROUTES } = await import("../../http/booking.routes");
const { checkServerKey, parseStart, toId } = await import("./core");
const { inQuietHours, whenIst, whenShort } = await import("./notify");
const { shortName } = await import("./view");

const found = (method: string, path: string) => BOOKING_ROUTES.find((r) => r.method === method && r.pattern.test(path))?.pattern.source;

describe("booking routes", () => {
  it("reads fixed paths before ids", () => {
    expect(found("GET", "/bookings/reviews")).toBe("^\\/bookings\\/reviews$");
    expect(found("GET", "/payments/refunds/pending")).toBe("^\\/payments\\/refunds\\/pending$");
    expect(found("POST", "/payouts/12/report")).toBe("^\\/payouts\\/([^/]+)\\/report$");
    expect(found("DELETE", "/payouts/12/report")).toBeUndefined();
  });

  it("treats a malformed id as not found", () => {
    expect(toId("12")).toBe(12);
    expect(() => toId("12abc")).toThrow("Not found");
    expect(() => toId("9".repeat(40))).toThrow("Not found");
  });

  it("refuses a server call without the exact key", () => {
    vi.stubEnv("PAYMENT_SERVER_KEY", "");
    expect(() => checkServerKey("PAYMENT_SERVER_KEY", "")).toThrow("Not allowed");
    vi.stubEnv("PAYMENT_SERVER_KEY", "0123456789abcdef");
    expect(() => checkServerKey("PAYMENT_SERVER_KEY", "0123456789abcdeF")).toThrow("Not allowed");
    expect(() => checkServerKey("PAYMENT_SERVER_KEY", "0123456789abcdef")).not.toThrow();
    vi.unstubAllEnvs();
  });
});

describe("words and times", () => {
  it("writes session times in IST", () => {
    const d = new Date("2026-10-05T03:30:00Z");
    expect(whenIst(d)).toBe("Mon, 05 Oct 2026 at 09:00 AM IST");
    expect(whenShort(d)).toBe("Mon, 5 Oct · 9:00 AM");
  });

  it("knows quiet hours that run past midnight", () => {
    const at = (hhmm: string) => Date.parse(`2026-10-05T${hhmm}:00+05:30`);
    expect(inQuietHours(at("23:00"), 1320, 420)).toBe(true);
    expect(inQuietHours(at("07:00"), 1320, 420)).toBe(false);
  });

  it("takes a start time to the second, with a zone", () => {
    expect(parseStart("2026-10-05T09:00:00+05:30")?.toISOString()).toBe("2026-10-05T03:30:00.000Z");
    expect(() => parseStart("2026-10-05T09:00")).toThrow();
  });

  it("shortens a reviewer's name", () => {
    expect(shortName("Asha Rao")).toBe("Asha R.");
    expect(shortName("Asha")).toBe("Asha");
    expect(shortName(null)).toBeNull();
  });
});
