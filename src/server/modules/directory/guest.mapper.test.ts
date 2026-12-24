import { describe, expect, it } from "vitest";
import { endedIn, guestRef, lockedRoles, scrub, secretsOf } from "./guest.mapper";

const role = (id: number, title: string, organisation: string | null, period_text: string | null) => ({
  id, title, organisation, period_text, description: null,
});

describe("guest redaction", () => {
  it("treats a role as current unless it clearly ended in an earlier year", () => {
    expect(endedIn("2018 - 2021", 2026)).toBe(2021);
    expect(endedIn("2021 - present", 2026)).toBeNull();
    expect(endedIn("2021", 2026)).toBeNull();
    expect(endedIn("2024 to 2026", 2026)).toBeNull();
  });

  it("holds back current roles and others at the same organisation", () => {
    const career = [
      role(1, "VP Engineering", "Acme Technologies Pvt Ltd", "2022 - present"),
      role(2, "Engineer", "Acme", "2015 - 2018"),
      role(3, "Analyst", "Initech", "2012 - 2015"),
    ];
    expect([...lockedRoles(career, 2026)]).toEqual([1, 2]);
  });

  it("holds back the latest role when none is current", () => {
    const career = [role(1, "Lead", "Initech", "2015 - 2018"), role(2, "Head", "Globex", "2018 - 2021")];
    expect([...lockedRoles(career, 2026)]).toEqual([2]);
  });

  it("removes the employer and contact details from free text", () => {
    const secrets = secretsOf([role(1, "VP Engineering", "Acme Labs", "present")], "Building things at Globex", 2026);
    expect(scrub("VP Engineering at Acme Labs. Acme, Globex; me@x.io, www.x.io, +91 98765 43210", secrets)).toBe(
      "[hidden] at [hidden]. [hidden], [hidden]; [hidden], [hidden] [hidden]",
    );
    expect(scrub("Acmeville stays", secrets)).toBe("Acmeville stays");
  });

  it("keeps the preview reference that shared links already carry", () => {
    expect(guestRef("1")).toMatch(/^[0-9a-f]{16}$/);
    expect(guestRef("1")).toBe(guestRef("1"));
  });
});
