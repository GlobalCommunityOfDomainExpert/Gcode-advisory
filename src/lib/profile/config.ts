import { progress, stepsFor, type ProfileInput } from "./rules";
import type { Completion, ProfileDoc, ProfileRole, SectionId } from "./types";

/** What the editor shows around the steps. Which steps there are, and what they need, is in ./rules. */

export const TAB_DESC: Record<SectionId, string> = {
  basic: "The name and picture people see on your public profile.",
  expertise: "What you’re known for, so the right people can find you.",
  journey: "Where you’ve worked and studied.",
  about: "Introduce yourself in your own words.",
  services: "What you offer, at what rate, and when people can book you.",
  profile: "A snapshot of who you are and what you’re looking for.",
  projects: "Show what you’ve built.",
  company: "The key facts partners, experts and investors look for.",
  pitch: "What you do, what you need right now, and where you want to collaborate.",
  founder: "Who is building it, what stage you’re at and what funding you need.",
  team: "Who should GCODE and others get in touch with?",
  info: "How your institution appears on GCODE.",
  collab: "How you work with industry, startups and innovation.",
  programmes: "Your programmes, schemes, facilities and support activities.",
  contact: "Who should we reach out to?",
  invinfo: "Who you are and how to reach you.",
  invfocus: "What you invest in, at which stage and size.",
  poc: "Who manages this account. Private, never shown on your profile.",
};

export const subcategoryOf = (doc: Pick<ProfileDoc, "fields">) => doc.fields.subcategory ?? "";

export const stepsOf = (doc: ProfileDoc) => stepsFor(doc.role, subcategoryOf(doc));

export const profileInput = (doc: ProfileDoc): ProfileInput => ({
  category: doc.role,
  subcategory: subcategoryOf(doc),
  fields: doc.fields,
  lists: { ...doc.lists },
  files: doc.files,
  services: doc.services,
});

export function completion(doc: ProfileDoc): Completion {
  const p = progress(profileInput(doc));
  return { per: p.steps.map(({ id, label, filled, total }) => ({ id, label, filled, total })), pct: p.pct };
}

/** Index of the first incomplete tab, or -1. */
export const nextStep = (c: Completion) => c.per.findIndex((p) => p.filled < p.total);

/** Where a published profile appears. */
export const listedIn = (role: ProfileRole) => (role === "expert" ? "Find Experts" : "the GCODE directory");

export function emptyProfile(role: ProfileRole, fullName: string): ProfileDoc {
  return {
    role,
    fields: { fullName },
    lists: { domains: [], skills: [], career: [], education: [], projects: [], contacts: [], expServes: [], lookingFor: [], bizCollab: [], invInd: [], invStage: [], invPref: [] },
    services: [],
    daysOff: [],
    files: {},
    published: false,
    verification: "",
    transferTo: "",
    payoutSet: false,
    paymentsEnabled: false,
  };
}
