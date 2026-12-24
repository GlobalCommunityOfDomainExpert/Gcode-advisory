"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Briefcase, Check, Eye, ListChecks, Search, Users, Wallet, type LucideIcon } from "lucide-react";
import { Button, Input, RemoveIconButton, Select, Textarea } from "@/components/atoms";
import { AddItemButton, Banner, Chip, FormField, IconTile, SelectableCard, StepIndicator, ToggleGroup, type StepStatus } from "@/components/molecules";
import { ApiError } from "@/lib/api/client";
import { useLoaded } from "@/lib/booking/use-loaded";
import { opportunitiesApi } from "@/lib/opportunities/client";
import {
  COMP_LABEL,
  EDUCATION_LABEL,
  ENGAGEMENT_LABEL,
  EXPERIENCE_LABEL,
  PERIOD_LABEL,
  START_LABEL,
  TYPE_LABEL,
  WORK_MODE_LABEL,
} from "@/lib/opportunities/labels";
import {
  COMP_PERIODS_FOR,
  COMP_TYPES_FOR,
  EDUCATION_LEVELS,
  ENGAGEMENTS,
  EXPERIENCE_LEVELS,
  LIMITS,
  OPPORTUNITY_TYPES,
  START_TYPES,
  WORK_MODES,
  opportunityInputSchema,
  type CompPeriod,
  type CompType,
  type EducationLevel,
  type Engagement,
  type ExperienceLevel,
  type LookupItem,
  type OpportunityDetail,
  type OpportunityFormLookups,
  type OpportunityInput,
  type OpportunityType,
  type SkillImportance,
  type StartType,
  type WorkMode,
} from "@/server/modules/opportunities/opportunities.schemas";
import { OpportunityDetailView, TYPE_ICON } from "./opportunity-detail";

// The structured post form: every choice is an enum or a lookup id, lists are short plain-text items, and there is no
// rich text. The same zod schema the API uses validates each step before moving on.

interface FormState {
  type: OpportunityType;
  title: string;
  summary: string;
  primaryDomainId: string;
  engagement: Engagement;
  workMode: WorkMode;
  hoursPerWeek: string;
  durationMonths: string;
  startType: StartType;
  startDate: string;
  applyBy: string;
  positions: string;
  experienceLevel: ExperienceLevel;
  minEducation: EducationLevel;
  compType: CompType;
  compMin: string;
  compMax: string;
  compPeriod: string;
  skills: { id: number; name: string; importance: SkillImportance }[];
  cityIds: number[];
  domainIds: number[];
  perkIds: number[];
  studyFieldIds: number[];
  languageIds: number[];
  responsibilities: string[];
  requirements: string[];
  niceToHave: string[];
}

const STEPS: { label: string; text: string; icon: LucideIcon; fields: string[] }[] = [
  { label: "Basics", text: "What the role is, and where.", icon: Briefcase, fields: ["type", "title", "summary", "primaryDomainId", "domainIds", "engagement", "workMode", "hoursPerWeek", "cityIds"] },
  { label: "Who", text: "Who fits the role.", icon: Users, fields: ["skills", "experienceLevel", "minEducation", "studyFieldIds", "languageIds"] },
  { label: "Terms", text: "Dates, openings and pay.", icon: Wallet, fields: ["durationMonths", "startType", "startDate", "applyBy", "positions", "compType", "compMin", "compMax", "compPeriod", "perkIds", "currency"] },
  { label: "Details", text: "What they will do and need.", icon: ListChecks, fields: ["responsibilities", "requirements", "niceToHave"] },
  { label: "Review", text: "Read it as applicants will.", icon: Eye, fields: [] },
];

const TYPE_HINT: Record<OpportunityType, string> = {
  JOB: "A paid role, salaried or hourly",
  INTERNSHIP: "For students and freshers, with or without a stipend",
  PROJECT: "A piece of work with a fixed budget, hourly rate or unpaid",
};

const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
const inDays = (n: number) => {
  const d = new Date(Date.now() + n * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function initialState(type: OpportunityType, from: OpportunityInput | null, skillNames: Map<number, string>): FormState {
  if (from) {
    return {
      ...from,
      primaryDomainId: String(from.primaryDomainId),
      hoursPerWeek: from.hoursPerWeek?.toString() ?? "",
      durationMonths: from.durationMonths?.toString() ?? "",
      startDate: from.startDate ?? "",
      positions: String(from.positions),
      compMin: from.compMin?.toString() ?? "",
      compMax: from.compMax?.toString() ?? "",
      compPeriod: from.compPeriod ?? "",
      skills: from.skills.map((s) => ({ id: s.skillId, name: skillNames.get(s.skillId) ?? `#${s.skillId}`, importance: s.importance })),
    };
  }
  const compType = COMP_TYPES_FOR[type][0];
  return {
    type,
    title: "",
    summary: "",
    primaryDomainId: "",
    engagement: "FULL_TIME",
    workMode: "ONSITE",
    hoursPerWeek: "",
    durationMonths: type === "JOB" ? "" : "3",
    startType: "IMMEDIATE",
    startDate: "",
    applyBy: inDays(14),
    positions: "1",
    experienceLevel: type === "INTERNSHIP" ? "STUDENT" : "FRESHER",
    minEducation: "ANY",
    compType,
    compMin: "",
    compMax: "",
    compPeriod: COMP_PERIODS_FOR[compType][0] ?? "",
    skills: [],
    cityIds: [],
    domainIds: [],
    perkIds: [],
    studyFieldIds: [],
    languageIds: [],
    responsibilities: [""],
    requirements: [],
    niceToHave: [],
  };
}

function toDraft(s: FormState) {
  const items = (a: string[]) => a.map((t) => t.trim()).filter(Boolean);
  return {
    type: s.type,
    title: s.title,
    summary: s.summary,
    primaryDomainId: Number(s.primaryDomainId) || 0,
    engagement: s.engagement,
    workMode: s.workMode,
    hoursPerWeek: numOrNull(s.hoursPerWeek),
    durationMonths: numOrNull(s.durationMonths),
    startType: s.startType,
    startDate: s.startType === "ON_DATE" ? s.startDate || null : null,
    applyBy: s.applyBy,
    positions: Number(s.positions) || 0,
    experienceLevel: s.experienceLevel,
    minEducation: s.minEducation,
    compType: s.compType,
    compMin: s.compType === "UNPAID" ? null : numOrNull(s.compMin),
    compMax: s.compType === "UNPAID" ? null : numOrNull(s.compMax),
    compPeriod: s.compType === "UNPAID" ? null : ((s.compPeriod || null) as CompPeriod | null),
    currency: "INR" as const,
    skills: s.skills.map((k) => ({ skillId: k.id, importance: k.importance })),
    cityIds: s.workMode === "REMOTE" ? [] : s.cityIds,
    domainIds: s.domainIds,
    perkIds: s.perkIds,
    studyFieldIds: s.studyFieldIds,
    languageIds: s.languageIds,
    responsibilities: items(s.responsibilities),
    requirements: items(s.requirements),
    niceToHave: items(s.niceToHave),
  };
}

/** The review step's preview: the same view applicants get. */
function previewOf(input: OpportunityInput, s: FormState, lookups: OpportunityFormLookups, posterName: string): OpportunityDetail {
  const pick = (list: LookupItem[], ids: number[]) => list.filter((x) => ids.includes(x.id));
  const domain = lookups.domains.find((d) => d.id === input.primaryDomainId) ?? { id: 0, name: "" };
  return {
    ...input,
    id: 0,
    status: "DRAFT",
    primaryDomain: domain,
    posterName,
    cities: lookups.cities.filter((c) => input.cityIds.includes(c.id)),
    skills: s.skills.map((k) => ({ id: k.id, name: k.name, importance: k.importance })),
    domains: pick(lookups.domains, input.domainIds),
    perks: pick(lookups.perks, input.perkIds),
    studyFields: pick(lookups.studyFields, input.studyFieldIds),
    languages: pick(lookups.languages, input.languageIds),
    createdAt: new Date().toISOString(),
    openedAt: null,
    isMine: true,
    myApplication: null,
    canApply: false,
  };
}

function MultiChips({ label, options, selected, max, onChange }: { label: string; options: LookupItem[]; selected: number[]; max: number; onChange: (ids: number[]) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-body text-text-primary font-medium">
        {label} <span className="text-small text-text-secondary">(up to {max})</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = selected.includes(o.id);
          return (
            <Chip
              key={o.id}
              type="button"
              selected={on}
              aria-pressed={on}
              disabled={!on && selected.length >= max}
              onClick={() => onChange(on ? selected.filter((x) => x !== o.id) : [...selected, o.id])}
            >
              {o.name}
            </Chip>
          );
        })}
      </div>
    </fieldset>
  );
}

function ItemList({ label, hint, items, onChange }: { label: string; hint: string; items: string[]; onChange: (items: string[]) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-body text-text-primary font-medium">{label}</legend>
      <p className="text-small text-text-secondary">{hint}</p>
      {items.map((t, i) => (
        <div key={i} className="flex items-center gap-2">
          <Input
            aria-label={`${label} ${i + 1}`}
            value={t}
            maxLength={LIMITS.item}
            onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))}
          />
          <RemoveIconButton ariaLabel={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(items.filter((_, j) => j !== i))} />
        </div>
      ))}
      {items.length < LIMITS.itemsPerKind && (
        <div onClick={() => onChange([...items, ""])}>
          <AddItemButton label={`Add ${label.toLowerCase()}`} />
        </div>
      )}
    </fieldset>
  );
}

/** Approved skills only, picked by id, each marked required or preferred. */
function SkillPicker({ value, onChange }: { value: FormState["skills"]; onChange: (v: FormState["skills"]) => void }) {
  const [term, setTerm] = useState("");
  const q = term.trim();
  const found = useLoaded<LookupItem[]>(q.length >= 2 ? `skills|${q.toLowerCase()}` : null, () => opportunitiesApi.searchSkills(q).catch(() => []));
  const choices = (found ?? []).filter((f) => !value.some((v) => v.id === f.id));
  const full = value.length >= LIMITS.skills;

  return (
    <div className="space-y-3">
      <Input icon={Search} aria-label="Search skills" placeholder={full ? `At most ${LIMITS.skills} skills` : "Search approved skills"} value={term} disabled={full} onChange={(e) => setTerm(e.target.value)} />
      {q.length >= 2 && choices.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Matching skills">
          {choices.map((c) => (
            <li key={c.id}>
              <Chip
                type="button"
                onClick={() => {
                  onChange([...value, { id: c.id, name: c.name, importance: value.some((v) => v.importance === "REQUIRED") ? "PREFERRED" : "REQUIRED" }]);
                  setTerm("");
                }}
              >
                + {c.name}
              </Chip>
            </li>
          ))}
        </ul>
      )}
      {q.length >= 2 && found !== null && choices.length === 0 && <p className="text-small text-text-secondary">No approved skill matches “{q}”.</p>}
      {value.length > 0 && (
        <ul className="space-y-2">
          {value.map((s) => (
            <li key={s.id} className="border-border-light flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
              <span className="text-body text-text-primary font-medium">{s.name}</span>
              <span className="flex items-center gap-2">
                <ToggleGroup
                  ariaLabel={`How important is ${s.name}`}
                  value={s.importance}
                  onChange={(v) => onChange(value.map((x) => (x.id === s.id ? { ...x, importance: v as SkillImportance } : x)))}
                  options={[
                    { value: "REQUIRED", label: "Required" },
                    { value: "PREFERRED", label: "Preferred" },
                  ]}
                />
                <RemoveIconButton ariaLabel={`Remove ${s.name}`} onClick={() => onChange(value.filter((x) => x.id !== s.id))} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What a visitor has typed, kept on this device while they sign in. */
export const DRAFT_KEY = "gcode.opportunity-draft";

export interface PostFormProps {
  lookups: OpportunityFormLookups;
  posterName: string;
  /** New post: its type. */
  type?: OpportunityType;
  /** Edit: the post's id, current values and its skills' names. */
  edit?: { id: number; input: OpportunityInput; skills: LookupItem[] };
  /** The public post page: keep the answers on this device, starting from what was kept (`draft`). */
  keep?: { draft: string | null };
  /** A visitor: the last button asks them to sign in instead of saving. */
  onSignIn?: () => void;
}

/** The kept answers, or a fresh form. A week old, or unreadable, counts as nothing kept. */
function restored(raw: string | null | undefined, fresh: FormState): { state: FormState; kept: boolean } {
  try {
    const { state, at } = JSON.parse(raw ?? "") as { state: FormState; at: number };
    if (state && Date.now() - at < 7 * 86400000) return { state: { ...fresh, ...state }, kept: true };
  } catch {
    // nothing kept
  }
  return { state: fresh, kept: false };
}

export function PostForm({ lookups, posterName, type = "JOB", edit, keep, onSignIn }: PostFormProps) {
  const router = useRouter();
  const [start] = useState(() => restored(keep?.draft, initialState(type, edit?.input ?? null, new Map(edit?.skills.map((s) => [s.id, s.name]) ?? []))));
  const [state, setState] = useState<FormState>(start.state);
  // back from signing in with a finished post: straight to the review
  const [step, setStep] = useState(() => (start.kept && opportunityInputSchema.safeParse(toDraft(start.state)).success ? STEPS.length - 1 : 0));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const keeping = !!keep;
  useEffect(() => {
    if (!keeping) return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ state, at: Date.now() }));
    } catch {
      // storage is off: the answers last only as long as the page
    }
  }, [keeping, state]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setState((s) => ({ ...s, [key]: value }));
  const err = (key: string) => errors[key];

  function setType(t: OpportunityType) {
    setState((s) => {
      const compType = COMP_TYPES_FOR[t].includes(s.compType) ? s.compType : COMP_TYPES_FOR[t][0];
      const period = COMP_PERIODS_FOR[compType].includes(s.compPeriod as CompPeriod) ? s.compPeriod : (COMP_PERIODS_FOR[compType][0] ?? "");
      // internships and projects need a length: offer the usual one
      const durationMonths = t !== "JOB" && !s.durationMonths ? "3" : s.durationMonths;
      return { ...s, type: t, compType, compPeriod: period, durationMonths };
    });
  }

  function setCompType(c: CompType) {
    setState((s) => ({ ...s, compType: c, compPeriod: COMP_PERIODS_FOR[c][0] ?? "", ...(c === "UNPAID" && { compMin: "", compMax: "" }) }));
  }

  /** Validates the whole post with the API's schema; returns the errors for the given steps' fields. */
  function check(upTo: number): { ok: boolean; input: OpportunityInput | null; errors: Record<string, string> } {
    const r = opportunityInputSchema.safeParse(toDraft(state));
    const fields = new Set(STEPS.slice(0, upTo + 1).flatMap((s) => s.fields));
    const next: Record<string, string> = {};
    if (!r.success) {
      for (const issue of r.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (fields.has(key) && !next[key]) next[key] = issue.message;
      }
    }
    setErrors(next);
    return { ok: Object.keys(next).length === 0, input: r.success ? r.data : null, errors: next };
  }

  function goNext() {
    if (check(step).ok) setStep((n) => Math.min(n + 1, STEPS.length - 1));
  }

  async function save() {
    const { ok, input, errors: found } = check(STEPS.length - 1);
    if (!ok || !input) {
      const firstBad = STEPS.findIndex((s) => s.fields.some((f) => found[f]));
      if (firstBad >= 0) setStep(firstBad);
      return;
    }
    setSaving(true);
    setFailure(null);
    try {
      const res = edit ? await opportunitiesApi.update(edit.id, input) : await opportunitiesApi.create(input);
      if (keeping) localStorage.removeItem(DRAFT_KEY);
      router.push(`/opportunities/mine/${res.post.id}`);
      router.refresh();
    } catch (e) {
      setFailure(e instanceof ApiError ? e.message : "The post couldn’t be saved. Please try again.");
      setSaving(false);
    }
  }

  const steps = STEPS.map((s, i) => ({ label: s.label, status: (i < step ? "completed" : i === step ? "current" : "upcoming") as StepStatus }));
  const parsed = step === STEPS.length - 1 ? opportunityInputSchema.safeParse(toDraft(state)) : null;
  const domainOptions = lookups.domains.filter((d) => String(d.id) !== state.primaryDomainId);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <nav aria-label="Post steps" className="bg-surface-light border-border-light sticky top-6 hidden space-y-1 rounded-lg border p-2 shadow-sm lg:block">
        {STEPS.map((s, i) => (
          <button
            key={s.label}
            type="button"
            // back to anything already passed; forward only through Next, which checks the step
            disabled={i > step}
            aria-current={i === step ? "step" : undefined}
            onClick={() => setStep(i)}
            className={`focus-visible:ring-primary flex w-full items-center gap-3 rounded-md p-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none ${i === step ? "bg-primary-light" : "enabled:hover:bg-bg-light disabled:opacity-60"}`}
          >
            <IconTile icon={i < step ? Check : s.icon} tone={i === step ? "solid" : i < step ? "success" : "neutral"} />
            <span className="min-w-0">
              <span className="text-body text-text-primary block font-semibold">{s.label}</span>
              <span className="text-small text-text-secondary block truncate">{s.text}</span>
            </span>
          </button>
        ))}
      </nav>

      <div className="bg-surface-light border-border-light min-w-0 rounded-lg border shadow-sm">
        <div className="border-border-light flex items-center gap-3 border-b px-6 py-4">
          <IconTile icon={STEPS[step].icon} size="lg" />
          <div className="min-w-0 flex-1">
            <h2 className="text-large text-text-primary font-bold">{STEPS[step].label}</h2>
            <p className="text-small text-text-secondary">{STEPS[step].text}</p>
          </div>
          <span className="text-small text-text-secondary bg-bg-subtle border-border-light shrink-0 rounded-full border px-2.5 py-0.5 font-medium">
            Step {step + 1} of {STEPS.length}
          </span>
        </div>
        <div className="space-y-6 p-6">
          <div className="lg:hidden">
            <StepIndicator steps={steps} />
          </div>

      {step === 0 && (
        <div className="space-y-5">
          <fieldset className="space-y-2">
            <legend className="text-body text-text-primary font-medium">Type</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {OPPORTUNITY_TYPES.map((t) => (
                <SelectableCard key={t} icon={TYPE_ICON[t]} title={TYPE_LABEL[t]} subtitle={TYPE_HINT[t]} selected={state.type === t} onSelect={() => setType(t)} />
              ))}
            </div>
          </fieldset>
          <FormField label="Title" htmlFor="title" required hint={`5–${LIMITS.title} characters, plain text`} error={err("title")}>
            <Input id="title" value={state.title} maxLength={LIMITS.title} error={!!err("title")} onChange={(e) => set("title", e.target.value)} />
          </FormField>
          <FormField label="Summary" htmlFor="summary" required hint={`20–${LIMITS.summary} characters, plain text`} error={err("summary")}>
            <Textarea id="summary" rows={4} value={state.summary} maxLength={LIMITS.summary} error={!!err("summary")} onChange={(e) => set("summary", e.target.value)} />
          </FormField>
          <FormField label="Main domain" htmlFor="domain" required error={err("primaryDomainId")}>
            <Select id="domain" value={state.primaryDomainId} error={!!err("primaryDomainId")} onChange={(e) => setState((s) => ({ ...s, primaryDomainId: e.target.value, domainIds: s.domainIds.filter((d) => String(d) !== e.target.value) }))}>
              <option value="">Choose a domain</option>
              {lookups.domains.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </FormField>
          <MultiChips label="Also relevant to" options={domainOptions} selected={state.domainIds} max={LIMITS.domains} onChange={(v) => set("domainIds", v)} />
          {err("domainIds") && <p className="text-small text-danger">{err("domainIds")}</p>}
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField label="Commitment" htmlFor="engagement">
              <ToggleGroup ariaLabel="Commitment" value={state.engagement} onChange={(v) => set("engagement", v as Engagement)} options={ENGAGEMENTS.map((e) => ({ value: e, label: ENGAGEMENT_LABEL[e] }))} />
            </FormField>
            <FormField label="Work mode" htmlFor="work-mode">
              <ToggleGroup ariaLabel="Work mode" value={state.workMode} onChange={(v) => set("workMode", v as WorkMode)} options={WORK_MODES.map((m) => ({ value: m, label: WORK_MODE_LABEL[m] }))} />
            </FormField>
          </div>
          <FormField label="Hours per week" htmlFor="hours" hint="Optional, 1–60" error={err("hoursPerWeek")}>
            <Input id="hours" type="number" min={1} max={LIMITS.hoursPerWeek} value={state.hoursPerWeek} error={!!err("hoursPerWeek")} onChange={(e) => set("hoursPerWeek", e.target.value)} />
          </FormField>
          {state.workMode !== "REMOTE" && (
            <>
              <MultiChips label="Cities" options={lookups.cities} selected={state.cityIds} max={LIMITS.cities} onChange={(v) => set("cityIds", v)} />
              {err("cityIds") && <p className="text-small text-danger">{err("cityIds")}</p>}
            </>
          )}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-5">
          <FormField label="Skills" htmlFor="skills" required hint={`1–${LIMITS.skills}; at least one required`} error={err("skills")}>
            <SkillPicker value={state.skills} onChange={(v) => set("skills", v)} />
          </FormField>
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField label="Experience" htmlFor="experience">
              <Select id="experience" value={state.experienceLevel} onChange={(e) => set("experienceLevel", e.target.value as ExperienceLevel)}>
                {EXPERIENCE_LEVELS.map((x) => (
                  <option key={x} value={x}>
                    {EXPERIENCE_LABEL[x]}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Minimum education" htmlFor="education">
              <Select id="education" value={state.minEducation} onChange={(e) => set("minEducation", e.target.value as EducationLevel)}>
                {EDUCATION_LEVELS.map((x) => (
                  <option key={x} value={x}>
                    {EDUCATION_LABEL[x]}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>
          <MultiChips label="Fields of study" options={lookups.studyFields} selected={state.studyFieldIds} max={LIMITS.studyFields} onChange={(v) => set("studyFieldIds", v)} />
          <MultiChips label="Languages" options={lookups.languages} selected={state.languageIds} max={LIMITS.languages} onChange={(v) => set("languageIds", v)} />
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5">
          <div className="grid gap-5 sm:grid-cols-3">
            <FormField label="Duration (months)" htmlFor="duration" required={state.type !== "JOB"} hint={state.type === "JOB" ? "Leave empty for an ongoing role" : "1–24"} error={err("durationMonths")}>
              <Input id="duration" type="number" min={1} max={LIMITS.durationMonths} value={state.durationMonths} error={!!err("durationMonths")} onChange={(e) => set("durationMonths", e.target.value)} />
            </FormField>
            <FormField label="Openings" htmlFor="positions" required error={err("positions")}>
              <Input id="positions" type="number" min={1} max={LIMITS.positions} value={state.positions} error={!!err("positions")} onChange={(e) => set("positions", e.target.value)} />
            </FormField>
            <FormField label="Apply by" htmlFor="apply-by" required error={err("applyBy")}>
              <Input id="apply-by" type="date" value={state.applyBy} error={!!err("applyBy")} onChange={(e) => set("applyBy", e.target.value)} />
            </FormField>
          </div>
          <FormField label="Starts" htmlFor="start-type">
            <ToggleGroup ariaLabel="Starts" value={state.startType} onChange={(v) => set("startType", v as StartType)} options={START_TYPES.map((s) => ({ value: s, label: START_LABEL[s] }))} />
          </FormField>
          {state.startType === "ON_DATE" && (
            <FormField label="Start date" htmlFor="start-date" required error={err("startDate")}>
              <Input id="start-date" type="date" value={state.startDate} error={!!err("startDate")} onChange={(e) => set("startDate", e.target.value)} />
            </FormField>
          )}
          <FormField label="Pay" htmlFor="comp-type" error={err("compType")}>
            <ToggleGroup ariaLabel="Pay type" value={state.compType} onChange={(v) => setCompType(v as CompType)} options={COMP_TYPES_FOR[state.type].map((c) => ({ value: c, label: COMP_LABEL[c] }))} />
          </FormField>
          {state.compType !== "UNPAID" && (
            <div className="grid gap-5 sm:grid-cols-3">
              <FormField label="From (₹)" htmlFor="comp-min" error={err("compMin")}>
                <Input id="comp-min" type="number" min={0} value={state.compMin} error={!!err("compMin")} onChange={(e) => set("compMin", e.target.value)} />
              </FormField>
              <FormField label="To (₹)" htmlFor="comp-max" error={err("compMax")}>
                <Input id="comp-max" type="number" min={0} value={state.compMax} error={!!err("compMax")} onChange={(e) => set("compMax", e.target.value)} />
              </FormField>
              <FormField label="Period" htmlFor="comp-period" error={err("compPeriod")}>
                <Select id="comp-period" value={state.compPeriod} onChange={(e) => set("compPeriod", e.target.value)}>
                  {COMP_PERIODS_FOR[state.compType].map((p) => (
                    <option key={p} value={p}>
                      {PERIOD_LABEL[p]}
                    </option>
                  ))}
                </Select>
              </FormField>
            </div>
          )}
          <MultiChips label="Perks" options={lookups.perks} selected={state.perkIds} max={LIMITS.perks} onChange={(v) => set("perkIds", v)} />
        </div>
      )}

      {step === 3 && (
        <div className="space-y-6">
          <ItemList label="Responsibility" hint="What the person will do. One short line each." items={state.responsibilities} onChange={(v) => set("responsibilities", v)} />
          {err("responsibilities") && <p className="text-small text-danger">{err("responsibilities")}</p>}
          <ItemList label="Requirement" hint="What they must have." items={state.requirements} onChange={(v) => set("requirements", v)} />
          {err("requirements") && <p className="text-small text-danger">{err("requirements")}</p>}
          <ItemList label="Nice to have" hint="Optional extras." items={state.niceToHave} onChange={(v) => set("niceToHave", v)} />
          {err("niceToHave") && <p className="text-small text-danger">{err("niceToHave")}</p>}
        </div>
      )}

      {step === 4 &&
        (parsed?.success ? (
          <div className="space-y-4">
            <Banner tone="info">
              {edit
                ? "Saving keeps the post in its current status."
                : onSignIn
                  ? "Sign in to finish. What you’ve written is kept on this device."
                  : "Your post is saved as a draft. Publish it from the next page when you’re ready."}
            </Banner>
            <div className="border-border-light rounded-md border p-5">
              <OpportunityDetailView withTitle o={previewOf(parsed.data, state, lookups, posterName)} />
            </div>
          </div>
        ) : (
          <Banner tone="warning">Some answers need fixing. Go back to the highlighted step.</Banner>
        ))}

      {failure && <Banner tone="danger">{failure}</Banner>}
        </div>

        <div className="border-border-light bg-bg-subtle flex flex-wrap items-center justify-between gap-3 rounded-b-lg border-t px-6 py-3.5">
        <Button variant="outline" onClick={() => (step === 0 ? router.back() : setStep(step - 1))} disabled={saving}>
          {step === 0 ? "Cancel" : "Back"}
        </Button>
        {step < STEPS.length - 1 ? (
          <Button onClick={goNext}>Next</Button>
        ) : (
          <Button onClick={onSignIn ?? save} loading={saving} disabled={!parsed?.success}>
            {edit ? "Save changes" : onSignIn ? "Sign in to post" : "Save draft"}
          </Button>
        )}
        </div>
      </div>
    </div>
  );
}
