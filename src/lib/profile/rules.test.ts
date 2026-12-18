import { describe, expect, it } from "vitest";
import { progress, requiredKeys, stepsFor, type ProfileInput } from "./rules";
import { isSubcategoryOf, type Category } from "./subcategories";

const profile = (category: Category, subcategory: string, over: Partial<ProfileInput> = {}): ProfileInput => ({
  category, subcategory, fields: {}, lists: {}, files: {}, services: [], ...over,
});
const ids = (category: Category, sub: string) => stepsFor(category, sub).map((s) => s.id);
const day = { on: true, s: "10:00", e: "12:00" };
const service = { type: "Mentoring", rate: "0", days: { sun: day, mon: day, tue: day, wed: day, thu: day, fri: day, sat: day } };

/** Everything the rules ask for, filled in. */
function complete(category: Category, subcategory: string): ProfileInput {
  const p = profile(category, subcategory, { services: [service] });
  for (const s of stepsFor(category, subcategory)) {
    for (const key of requiredKeys(category, subcategory, s.id)) {
      p.fields[key] = key === "pocAuth" ? "yes" : "x";
      p.lists[key] = ["x"];
      p.files[key] = "x";
    }
  }
  return p;
}

describe("profile steps", () => {
  it("adds founders only for startups and entrepreneurs", () => {
    expect(ids("startup", "Startup")).toContain("founder");
    expect(ids("startup", "Micro Enterprise")).not.toContain("founder");
  });

  it("adds programmes only for institutions that run them", () => {
    expect(ids("institute", "Business Incubator")).toContain("programmes");
    expect(ids("institute", "University")).not.toContain("programmes");
  });

  it("gives organisations a private account owner step, and solo accounts none", () => {
    expect(stepsFor("startup", "Startup").find((s) => s.id === "poc")?.visibility).toBe("private");
    expect(ids("startup", "Individual Entrepreneur")).not.toContain("poc");
    expect(ids("investor", "Lead Angel Investor")).not.toContain("poc");
    expect(ids("expert", "Business Consultant")).not.toContain("poc");
  });
});

describe("required fields", () => {
  it("asks an organisation for its name and logo, a person for their own name", () => {
    expect(requiredKeys("startup", "Startup", "basic")).toEqual(["bizName", "logo", "subcategory"]);
    expect(requiredKeys("startup", "Startup", "company")).toEqual(["industry", "location"]);
    expect(requiredKeys("startup", "Aspiring Entrepreneur", "basic")).toEqual(["fullName", "subcategory"]);
    expect(requiredKeys("startup", "Aspiring Entrepreneur", "company")).toEqual(["industry", "location"]);
    expect(requiredKeys("investor", "Venture Capital Firm", "basic")).toEqual(["invName", "subcategory"]);
    expect(requiredKeys("investor", "Individual Angel Investor", "invinfo")).toEqual(["invName", "location"]);
    expect(requiredKeys("expert", "Business Consultant", "basic")).toEqual(["fullName", "subcategory"]);
  });

  it("publishes every category once its required items are filled", () => {
    const cases: [Category, string][] = [
      ["expert", "Business Consultant"], ["intern", "Fresher"], ["startup", "Startup"], ["institute", "NGO"], ["investor", "Family Office"],
    ];
    for (const [category, sub] of cases) expect(progress(complete(category, sub))).toMatchObject({ pct: 100, canPublish: true });
  });

  it("needs a subcategory that belongs to the category", () => {
    expect(isSubcategoryOf("intern", "Startup")).toBe(false);
    const p = { ...complete("intern", "Fresher"), subcategory: "Startup" };
    expect(progress(p).missing).toEqual([{ step: "basic", key: "subcategory" }]);
  });

  it("does not count blank text or an unticked box", () => {
    const p = complete("startup", "Startup");
    p.fields.industry = "  ";
    p.fields.pocAuth = "false";
    expect(progress(p).missing).toEqual([{ step: "poc", key: "pocAuth" }, { step: "company", key: "industry" }]);
  });

  it("marks a step with nothing required as optional", () => {
    const journey = progress(profile("expert", "")).steps.find((s) => s.id === "journey");
    expect(journey).toMatchObject({ filled: 0, total: 0 });
  });

  it("asks providers for a priced, scheduled service and community experts for none", () => {
    const p = complete("expert", "Business Consultant");
    expect(progress({ ...p, services: [] }).missing.map((m) => m.key)).toEqual(["serviceType", "pricedSchedule"]);
    expect(progress({ ...p, services: [{ ...service, rate: "" }] }).canPublish).toBe(false);
    expect(progress({ ...p, services: [], fields: { ...p.fields, engagement: "community" } }).canPublish).toBe(true);
  });

  it("never shows 100% while something is missing", () => {
    const p = complete("expert", "Business Consultant");
    p.fields.linkedin = "";
    expect(progress(p).pct).toBeLessThan(100);
  });
});
