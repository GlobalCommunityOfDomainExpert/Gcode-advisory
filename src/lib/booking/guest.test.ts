import { describe, expect, it } from "vitest";
import { safeRedirect } from "../auth/safe-redirect";
import { guestAsPublic, guestReturnHref, guestReturnPath } from "./guest";
import type { GuestExpertProfile } from "./types";

const ref = "0123456789abcdef";
const base: GuestExpertProfile = {
  ref, initials: "P.S.", bookable: true, status: "BOOKABLE", skills: [], domains: ["Product", "SaaS"],
  services: [], careerCount: 1, educationCount: 0, reviewCount: 0, paymentsEnabled: false,
};

describe("guest preview", () => {
  it("sign-in and sign-up come back to the same expert through the safe-redirect check", () => {
    for (const page of ["sign-in", "sign-up"] as const) {
      const redirect = new URL(guestReturnHref(page, ref), "http://x").searchParams.get("redirect");
      expect(safeRedirect(redirect)).toBe(`/directory/preview/${ref}/continue`);
    }
  });

  it("a Book press keeps the intent and the service through sign-up", () => {
    const redirect = new URL(guestReturnHref("sign-up", ref, { service: "Mock interview & CV" }), "http://x").searchParams.get("redirect");
    const back = new URL(safeRedirect(redirect), "http://x");
    expect(back.pathname).toBe(`/directory/preview/${ref}/continue`);
    expect(back.searchParams.get("book")).toBe("1");
    expect(back.searchParams.get("service")).toBe("Mock interview & CV");
  });

  it("the navbar comes back to the page the visitor was on", () => {
    expect(guestReturnPath("/directory", "?domain=Healthcare")).toBe("/directory?domain=Healthcare");
    expect(guestReturnPath(`/directory/preview/${ref}`, "")).toBe(`/directory/preview/${ref}/continue`);
    expect(guestReturnPath("/somewhere-else", "")).toBe("/dashboard");
  });

  it("shows the name with expertise in place of the headline", () => {
    expect(guestAsPublic({ ...base, name: "Priya Sharma" })).toMatchObject({ name: "Priya Sharma", headline: "Product · SaaS" });
  });

  it("still draws against a database that sends version 1 (initials, no career)", () => {
    expect(guestAsPublic(base)).toMatchObject({ name: "P.S.", career: [], education: [] });
  });
});
