import { isOrganisation, isStartupSubcategory, isSubcategoryOf, runsProgrammes, type Category } from "./subcategories";
import type { Service } from "./types";

/**
 * Which steps a profile has, what each one needs before it can be published, and how complete it is. The one place for
 * these rules: the editor shows them and the server enforces them. Only required items count.
 *
 * Replaces tabChecks (./config) and GCODE_PROFILE_API's recompute once the new fields are in the editor and database;
 * until then the running app still uses those two.
 */

export type StepId =
  | "basic" | "expertise" | "journey" | "about" | "services" | "profile" | "projects"
  | "poc" | "company" | "pitch" | "founder" | "team"
  | "info" | "collab" | "programmes" | "contact"
  | "invinfo" | "invfocus";

export interface Step {
  id: StepId;
  label: string;
  /** `public` shows on the profile, `contact` only after getting in touch, `private` never leaves the owner. */
  visibility: "public" | "contact" | "private";
}

export interface ProfileInput {
  category: Category;
  /** "" until chosen. */
  subcategory: string;
  fields: Partial<Record<string, string>>;
  lists: Partial<Record<string, readonly unknown[]>>;
  files: Partial<Record<string, unknown>>;
  services: readonly Pick<Service, "type" | "rate" | "days">[];
}

const step = (id: StepId, label: string, visibility: Step["visibility"] = "public"): Step => ({ id, label, visibility });

export function stepsFor(category: Category, sub: string): Step[] {
  const basic = step("basic", "Basic info");
  const owner = isOrganisation(category, sub) ? [step("poc", "Account owner", "private")] : [];
  switch (category) {
    case "expert":
      return [basic, step("expertise", "Expertise"), step("journey", "Career & education"), step("about", "About you"), step("services", "Services")];
    case "intern":
      return [basic, step("profile", "Your profile"), step("journey", "Career & education"), step("projects", "Projects")];
    case "startup":
      return [
        basic,
        ...owner,
        step("company", "Business details"),
        step("pitch", "Needs & collaboration"),
        ...(isStartupSubcategory(category, sub) ? [step("founder", "Founders & funding")] : []),
        step("team", "Public contact", "contact"),
      ];
    case "institute":
      return [
        basic,
        ...owner,
        step("info", "Institution details"),
        step("collab", "Collaboration"),
        ...(runsProgrammes(category, sub) ? [step("programmes", "Programmes & support")] : []),
        step("contact", "Public contact", "contact"),
      ];
    case "investor":
      return [basic, ...owner, step("invinfo", "Investor details"), step("invfocus", "Investment focus")];
  }
}

/** A step with no entry is fully optional. */
const REQUIRED: Record<Category, Partial<Record<StepId, readonly string[]>>> = {
  intern: { profile: ["currentTitle", "city", "college", "course", "skills", "lookingFor"] },
  expert: { expertise: ["engagement", "domains", "currentTitle", "skills", "city", "years", "linkedin"], about: ["bio"] },
  startup: { company: ["bizName", "industry", "location"], pitch: ["pitch", "needs"], founder: ["stage"] },
  institute: { info: ["website", "location"], collab: ["collabInt"], programmes: ["programmes"] },
  investor: { invinfo: ["invName", "invCity"], invfocus: ["invInd", "invStage", "invRange"] },
};
const OWNER_REQUIRED = ["pocName", "pocDesig", "pocEmail", "pocPhone", "pocAuth"];
/** The organisation's name, asked on Basic info instead of the account holder's. */
const ORG_NAME = { startup: "bizName", institute: "instName", investor: "invName" } as const;

/** The keys that must be filled on one step. */
export function requiredKeys(category: Category, sub: string, id: StepId): string[] {
  if (id === "poc") return OWNER_REQUIRED;
  const keys = [...(REQUIRED[category][id] ?? [])];
  const orgName = category === "expert" || category === "intern" ? null : ORG_NAME[category];
  if (id === "basic") {
    const name = orgName && isOrganisation(category, sub) ? [orgName, ...(category === "investor" ? [] : ["logo"])] : ["fullName"];
    return [...name, "subcategory"];
  }
  if (!orgName) return keys;
  // an organisation's name is already on Basic info; a solo entrepreneur may not have a business name at all
  if (isOrganisation(category, sub) || id === "company") return keys.filter((k) => k !== orgName);
  return keys;
}

const LISTS = new Set(["domains", "skills", "lookingFor", "invInd", "invStage"]);
const FILES = new Set(["logo", "photo"]);

function filled(p: ProfileInput, key: string): boolean {
  if (key === "subcategory") return isSubcategoryOf(p.category, p.subcategory);
  if (LISTS.has(key)) return (p.lists[key]?.length ?? 0) > 0;
  if (FILES.has(key)) return !!p.files[key];
  // a checkbox: only a tick counts
  if (key === "pocAuth") return p.fields[key] === "yes";
  return !!p.fields[key]?.trim();
}

/** Experts who offer sessions need a named service with a rate (0 = free) and hours. Community members are not asked. */
function serviceChecks(p: ProfileInput): { key: string; ok: boolean }[] {
  if (p.fields.engagement === "community") return [];
  return [
    { key: "serviceType", ok: p.services.length > 0 && p.services.every((s) => !!s.type) },
    { key: "pricedSchedule", ok: p.services.some((s) => s.rate !== "" && Object.values(s.days).some((d) => d.on)) },
  ];
}

function checks(p: ProfileInput, id: StepId): { key: string; ok: boolean }[] {
  if (id === "services") return serviceChecks(p);
  return requiredKeys(p.category, p.subcategory, id).map((key) => ({ key, ok: filled(p, key) }));
}

export interface StepProgress extends Step {
  filled: number;
  /** 0 = the step is optional. */
  total: number;
}

export interface Progress {
  steps: StepProgress[];
  pct: number;
  /** What still blocks publishing, in step order. */
  missing: { step: StepId; key: string }[];
  canPublish: boolean;
}

export function progress(p: ProfileInput): Progress {
  const missing: Progress["missing"] = [];
  let done = 0;
  let needed = 0;
  const steps = stepsFor(p.category, p.subcategory).map((s) => {
    const list = checks(p, s.id);
    const ok = list.filter((c) => c.ok).length;
    missing.push(...list.filter((c) => !c.ok).map((c) => ({ step: s.id, key: c.key })));
    done += ok;
    needed += list.length;
    return { ...s, filled: ok, total: list.length };
  });
  return { steps, pct: Math.floor((done / needed) * 100), missing, canPublish: missing.length === 0 };
}
