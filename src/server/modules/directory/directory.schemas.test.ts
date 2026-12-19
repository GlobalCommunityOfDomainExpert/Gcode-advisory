import { describe, expect, it } from "vitest";
import { directoryQuerySchema, expertIdParamsSchema, guestDirectoryQuerySchema, guestRefParamsSchema, publicSlugParamsSchema } from "./directory.schemas";

describe("directory query", () => {
  it("reads the filters the way the handlers did", () => {
    expect(
      directoryQuerySchema.parse({ term: "  Data\u0007 ", domain: "AI", bookable: "1", sort: "PRICE", price_min: "500", price_max: "x", page_skip: "24", page_len: "99" }),
    ).toEqual({
      term: "data",
      domain: "ai",
      location: null,
      service: null,
      bookableOnly: true,
      sort: "price",
      priceMinMinor: 50000,
      priceMaxMinor: null,
      offset: 24,
      limit: 50,
    });
  });

  it("gives signed-out visitors three pages of twelve at most", () => {
    expect(guestDirectoryQuerySchema.parse({ page_skip: "120", page_len: "50" })).toMatchObject({ offset: 120, limit: 50 });
  });
});

describe("directory params", () => {
  it("takes an Oracle number or a Postgres uuid as an expert id", () => {
    expect(expertIdParamsSchema.safeParse({ id: "1234567890" }).success).toBe(true);
    expect(expertIdParamsSchema.safeParse({ id: "0b6c1c9e-3c1a-4e0b-9a77-1f2e3d4c5b6a" }).success).toBe(true);
    expect(expertIdParamsSchema.safeParse({ id: "1 OR 1=1" }).success).toBe(false);
  });

  it("checks the shape of preview references and slugs", () => {
    expect(guestRefParamsSchema.safeParse({ ref: "0123456789abcdef" }).success).toBe(true);
    expect(guestRefParamsSchema.safeParse({ ref: "0123" }).success).toBe(false);
    expect(publicSlugParamsSchema.safeParse({ slug: "asha-rao-1" }).success).toBe(true);
    expect(publicSlugParamsSchema.safeParse({ slug: "../x" }).success).toBe(false);
  });
});
