import { afterEach, describe, expect, it, vi } from "vitest";
import { actOnBooking, createBooking, getNext, savePayoutAccount } from "./client";

afterEach(() => vi.unstubAllGlobals());

const reply = (body: unknown, status = 200) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe("booking API client", () => {
  it("calls the /api/v1 routes under the app's base path: Next does not add it to fetch()", async () => {
    const fetched = reply({ data: { days: [] } });
    vi.stubGlobal("fetch", fetched);
    await getNext(7);
    expect(fetched.mock.calls[0][0]).toBe("/advisory/api/v1/booking/next?service=7");
  });

  it("unwraps the envelope into an ApiResult", async () => {
    vi.stubGlobal("fetch", reply({ data: { days: [{ day: "2026-10-20", firstSlot: "2026-10-20T04:30:00Z" }] } }));
    expect(await getNext(7)).toEqual({ ok: true, status: 200, data: { days: [{ day: "2026-10-20", firstSlot: "2026-10-20T04:30:00Z" }] } });
  });

  it("sends writes as JSON with the right method", async () => {
    const fetched = reply({ data: { id: 42 } }, 201);
    vi.stubGlobal("fetch", fetched);
    const res = await createBooking({ serviceId: 12, startAt: "2026-10-20T04:30:00Z", note: "Hello, about my pitch deck" });
    expect(res).toMatchObject({ ok: true, data: { id: 42 } });
    const [url, init] = fetched.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/advisory/api/v1/booking");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ serviceId: 12, startAt: "2026-10-20T04:30:00Z", note: "Hello, about my pitch deck" });

    const put = reply({ data: { hasAccount: true } });
    vi.stubGlobal("fetch", put);
    await savePayoutAccount({ method: "UPI", holderName: "Asha Rao", upiId: "asha@okbank" });
    expect(put.mock.calls[0][0]).toBe("/advisory/api/v1/payout/account");
    expect((put.mock.calls[0][1] as RequestInit).method).toBe("PUT");
  });

  it("passes the error envelope's message and status through, for the components' 409/404 handling", async () => {
    vi.stubGlobal("fetch", reply({ error: { code: "CONFLICT", message: "That time is no longer available" } }, 409));
    expect(await actOnBooking(42, "accept")).toEqual({ ok: false, status: 409, error: "That time is no longer available" });
  });

  it("never shows a bare status, and says so when the network fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>", { status: 502 })));
    expect(await getNext(7)).toEqual({ ok: false, status: 502, error: "Something went wrong. Please try again." });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    expect(await getNext(7)).toMatchObject({ ok: false, status: 0, error: expect.stringContaining("Network problem") });
  });
});
