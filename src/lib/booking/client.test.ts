import { afterEach, describe, expect, it, vi } from "vitest";
import { getNext } from "./client";

afterEach(() => vi.unstubAllGlobals());

describe("booking API client", () => {
  it("calls our routes under the app's base path: Next does not add it to fetch()", async () => {
    const fetched = vi.fn().mockResolvedValue(new Response(JSON.stringify({ days: [] })));
    vi.stubGlobal("fetch", fetched);
    await getNext(7);
    expect(fetched.mock.calls[0][0]).toBe("/advisory/api/booking/next?service=7");
  });
});
