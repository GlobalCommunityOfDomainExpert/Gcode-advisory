import { z } from "zod";

// API contract for /api/v1/opportunities: posting, browsing, applying and the applicant pipeline.
// Shared with src/lib/opportunities/* and the client components (no server-only import here).
//
// Every field a future matching or notification system could use is an enum (mirrored by a CHECK in
// docs/sql/{postgres,oracle}/02_opportunities_2026-12-18.sql) or a lookup id. Free text is only the title, the summary
// and short list items, all plain text.

// ── Enums ────────────────────────────────────────────────────────────────

export const OPPORTUNITY_TYPES = ["JOB", "INTERNSHIP", "PROJECT"] as const;
export const ENGAGEMENTS = ["FULL_TIME", "PART_TIME"] as const;
export const WORK_MODES = ["ONSITE", "REMOTE", "HYBRID"] as const;
export const START_TYPES = ["IMMEDIATE", "ON_DATE", "FLEXIBLE"] as const;
export const EXPERIENCE_LEVELS = ["STUDENT", "FRESHER", "0_2", "2_5", "5_PLUS"] as const;
export const EDUCATION_LEVELS = ["ANY", "HIGH_SCHOOL", "DIPLOMA", "BACHELORS", "MASTERS", "DOCTORATE"] as const;
export const COMP_TYPES = ["UNPAID", "STIPEND", "SALARY", "FIXED_BUDGET", "HOURLY_RATE"] as const;
export const COMP_PERIODS = ["HOUR", "MONTH", "YEAR", "ONE_TIME"] as const;
export const POST_STATUSES = ["DRAFT", "OPEN", "PAUSED", "CLOSED"] as const;
export const POST_ACTIONS = ["activate", "pause", "resume", "close"] as const;
export const CLOSE_REASONS = ["FILLED", "CANCELLED", "OTHER"] as const;
export const APPLICATION_STATUSES = ["APPLIED", "SHORTLISTED", "HIRED", "REJECTED"] as const;
export const APPLICATION_ACTIONS = ["shortlist", "hire", "reject"] as const;
export const REJECT_REASONS = ["SKILLS_MISMATCH", "EXPERIENCE_MISMATCH", "POSITION_FILLED", "NOT_AVAILABLE", "OTHER"] as const;
export const APPLY_SOURCES = ["BROWSE", "DIRECT_LINK", "RECOMMENDATION"] as const;
export const ITEM_KINDS = ["RESPONSIBILITY", "REQUIREMENT", "NICE_TO_HAVE"] as const;
export const SKILL_IMPORTANCE = ["REQUIRED", "PREFERRED"] as const;

export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];
export type Engagement = (typeof ENGAGEMENTS)[number];
export type WorkMode = (typeof WORK_MODES)[number];
export type StartType = (typeof START_TYPES)[number];
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];
export type CompType = (typeof COMP_TYPES)[number];
export type CompPeriod = (typeof COMP_PERIODS)[number];
export type PostStatus = (typeof POST_STATUSES)[number];
export type PostAction = (typeof POST_ACTIONS)[number];
export type CloseReason = (typeof CLOSE_REASONS)[number];
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export type ApplicationAction = (typeof APPLICATION_ACTIONS)[number];
export type RejectReason = (typeof REJECT_REASONS)[number];
export type ApplySource = (typeof APPLY_SOURCES)[number];
export type ItemKind = (typeof ITEM_KINDS)[number];
export type SkillImportance = (typeof SKILL_IMPORTANCE)[number];

/** Which pay types each post type allows (the DB CHECK ck_gcode_opp_comp_fit says the same). */
export const COMP_TYPES_FOR: Record<OpportunityType, readonly CompType[]> = {
  JOB: ["SALARY", "HOURLY_RATE"],
  INTERNSHIP: ["UNPAID", "STIPEND"],
  PROJECT: ["UNPAID", "FIXED_BUDGET", "HOURLY_RATE"],
};

/** The pay period each pay type allows (null: no amounts). */
export const COMP_PERIODS_FOR: Record<CompType, readonly CompPeriod[]> = {
  UNPAID: [],
  STIPEND: ["MONTH"],
  SALARY: ["MONTH", "YEAR"],
  FIXED_BUDGET: ["ONE_TIME"],
  HOURLY_RATE: ["HOUR"],
};

// Roles, as the session spells them (gcode_roles.role_name upper-cased).
/** May post and manage opportunities. STARTUP is BUSINESS on tokens issued before the rename. */
export const POSTER_ROLES = ["EXPERT", "BUSINESS", "STARTUP", "INSTITUTION"] as const;
/** May never apply: browse-only in Advisory, or no role chosen yet. */
export const NON_APPLICANT_ROLES = ["ADMIN", "INVESTOR", "NONE"] as const;

export const canPost = (role: string) => (POSTER_ROLES as readonly string[]).includes(role);
export const canApply = (role: string) => !!role && !(NON_APPLICANT_ROLES as readonly string[]).includes(role);

// ── Consent ──────────────────────────────────────────────────────────────

/** Bump the version whenever the text changes: an apply with an older version is refused (409). */
export const CONSENT_VERSION = "2026-12-18";
export const CONSENT_TEXT =
  "I agree to share the contact details shown above with the poster of this opportunity, so they can contact me about my application. " +
  "They are shared only with this poster and are copied as they are now.";

// ── Field limits (repeated by the DB CHECKs) ─────────────────────────────

export const LIMITS = {
  title: 120,
  summary: 500,
  item: 200,
  itemsPerKind: 10,
  skills: 15,
  cities: 10,
  domains: 5,
  perks: 10,
  studyFields: 10,
  languages: 10,
  positions: 100,
  durationMonths: 24,
  hoursPerWeek: 60,
  amount: 100_000_000,
} as const;

// ── Helpers ──────────────────────────────────────────────────────────────

// Control characters (except tab/newline in the summary) are removed, spaces collapsed, then the length is checked.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const CONTROL_AND_BREAKS = /[\u0000-\u001F\u007F]/g;

/** One-line plain text: control characters and line breaks stripped, spaces collapsed, trimmed. */
export const lineText = (max: number, min = 1) =>
  z
    .string()
    .transform((s) => s.replace(CONTROL_AND_BREAKS, " ").replace(/\s+/g, " ").trim())
    .pipe(z.string().min(min, "Required").max(max, `At most ${max} characters`));

/** Multi-line plain text: control characters stripped (line breaks kept), trimmed. */
export const blockText = (max: number, min = 1) =>
  z
    .string()
    .transform((s) => s.replace(CONTROL, "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim())
    .pipe(z.string().min(min, "Required").max(max, `At most ${max} characters`));

export const idSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const lookupId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), "Not a real date");
const uniqueIds = (max: number) =>
  z
    .array(lookupId)
    .max(max, `At most ${max}`)
    .refine((a) => new Set(a).size === a.length, "Listed twice");
const items = z.array(lineText(LIMITS.item)).max(LIMITS.itemsPerKind, `At most ${LIMITS.itemsPerKind}`);

// ── Params ───────────────────────────────────────────────────────────────

export const opportunityParamsSchema = z.object({ id: idSchema });
export const applicationParamsSchema = z.object({ id: idSchema, appId: idSchema });

// ── Create / edit ────────────────────────────────────────────────────────

const opportunityFields = z.object({
  type: z.enum(OPPORTUNITY_TYPES),
  title: lineText(LIMITS.title, 5),
  summary: blockText(LIMITS.summary, 20),
  primaryDomainId: lookupId,
  engagement: z.enum(ENGAGEMENTS),
  workMode: z.enum(WORK_MODES),
  hoursPerWeek: z.number().int().min(1).max(LIMITS.hoursPerWeek).nullable(),
  durationMonths: z.number().int().min(1).max(LIMITS.durationMonths).nullable(),
  startType: z.enum(START_TYPES),
  startDate: isoDay.nullable(),
  applyBy: isoDay,
  positions: z.number().int().min(1).max(LIMITS.positions),
  experienceLevel: z.enum(EXPERIENCE_LEVELS),
  minEducation: z.enum(EDUCATION_LEVELS),
  compType: z.enum(COMP_TYPES),
  compMin: z.number().int().min(0).max(LIMITS.amount).nullable(),
  compMax: z.number().int().min(0).max(LIMITS.amount).nullable(),
  compPeriod: z.enum(COMP_PERIODS).nullable(),
  currency: z.literal("INR").default("INR"),
  skills: z
    .array(z.object({ skillId: lookupId, importance: z.enum(SKILL_IMPORTANCE) }))
    .min(1, "Add at least one skill")
    .max(LIMITS.skills, `At most ${LIMITS.skills} skills`),
  cityIds: uniqueIds(LIMITS.cities),
  domainIds: uniqueIds(LIMITS.domains),
  perkIds: uniqueIds(LIMITS.perks),
  studyFieldIds: uniqueIds(LIMITS.studyFields),
  languageIds: uniqueIds(LIMITS.languages),
  responsibilities: items,
  requirements: items,
  niceToHave: items,
});

/** POST /api/v1/opportunities and PATCH /api/v1/opportunities/:id. Edits send the whole post (junctions are replaced). */
export const opportunityInputSchema = opportunityFields.superRefine((v, ctx) => {
  const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });

  if (!COMP_TYPES_FOR[v.type].includes(v.compType)) issue("compType", `A ${v.type.toLowerCase()} can't be ${v.compType.toLowerCase()}`);
  if (v.compType === "UNPAID") {
    if (v.compMin !== null || v.compMax !== null || v.compPeriod !== null) issue("compType", "An unpaid post has no amounts");
  } else {
    if (v.compMin === null && v.compMax === null) issue("compMin", "Give an amount or a range");
    if (v.compMin !== null && v.compMax !== null && v.compMin > v.compMax) issue("compMax", "The maximum is below the minimum");
    if (v.compPeriod === null || !COMP_PERIODS_FOR[v.compType].includes(v.compPeriod)) issue("compPeriod", "Pick a pay period that fits the pay type");
  }

  if (v.startType === "ON_DATE" && !v.startDate) issue("startDate", "Pick a start date");
  if (v.startType !== "ON_DATE" && v.startDate) issue("startDate", "Only a post that starts on a date has a start date");
  if (v.startDate && v.startDate < v.applyBy) issue("startDate", "The start date is before the apply-by date");

  if (v.type !== "JOB" && v.durationMonths === null) issue("durationMonths", "Give a duration");
  if (v.workMode !== "REMOTE" && v.cityIds.length === 0) issue("cityIds", "Pick at least one city, or make the post remote");
  if (v.domainIds.includes(v.primaryDomainId)) issue("domainIds", "The main domain is already set");

  const skillIds = v.skills.map((s) => s.skillId);
  if (new Set(skillIds).size !== skillIds.length) issue("skills", "A skill is listed twice");
  if (!v.skills.some((s) => s.importance === "REQUIRED")) issue("skills", "Mark at least one skill as required");
});

export type OpportunityInput = z.infer<typeof opportunityInputSchema>;
/** What the form sends, before defaults (currency). */
export type OpportunityInputDraft = z.input<typeof opportunityInputSchema>;

// ── Status changes ───────────────────────────────────────────────────────

export const postStatusBodySchema = z
  .object({ action: z.enum(POST_ACTIONS), closeReason: z.enum(CLOSE_REASONS).optional() })
  .superRefine((v, ctx) => {
    if (v.action === "close" && !v.closeReason) ctx.addIssue({ code: "custom", path: ["closeReason"], message: "Give a reason for closing" });
    if (v.action !== "close" && v.closeReason) ctx.addIssue({ code: "custom", path: ["closeReason"], message: "Only closing takes a reason" });
  });
export type PostStatusBody = z.infer<typeof postStatusBodySchema>;

export const applicationStatusBodySchema = z
  .object({ action: z.enum(APPLICATION_ACTIONS), rejectReason: z.enum(REJECT_REASONS).optional() })
  .superRefine((v, ctx) => {
    if (v.action === "reject" && !v.rejectReason) ctx.addIssue({ code: "custom", path: ["rejectReason"], message: "Give a reason" });
    if (v.action !== "reject" && v.rejectReason) ctx.addIssue({ code: "custom", path: ["rejectReason"], message: "Only rejecting takes a reason" });
  });
export type ApplicationStatusBody = z.infer<typeof applicationStatusBodySchema>;

// ── Apply ────────────────────────────────────────────────────────────────

/** POST /api/v1/opportunities/:id/apply. Contact details are never taken from here: they come from gcode_users. */
export const applyBodySchema = z.object({
  consent: z.literal(true, { message: "Tick the consent box to apply" }),
  consentVersion: z.string().min(1).max(20),
  sharePhone: z.boolean().default(false),
  source: z.enum(APPLY_SOURCES).default("BROWSE"),
});
export type ApplyBody = z.infer<typeof applyBodySchema>;

// ── Queries ──────────────────────────────────────────────────────────────

const optionalQueryId = idSchema.optional();
const pageFields = {
  limit: z.coerce.number().int().min(1).max(50).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
};

/** GET /api/v1/opportunities: exact filters by enum or lookup id; q searches titles only. */
export const browseQuerySchema = z.object({
  type: z.enum(OPPORTUNITY_TYPES).optional(),
  workMode: z.enum(WORK_MODES).optional(),
  engagement: z.enum(ENGAGEMENTS).optional(),
  experienceLevel: z.enum(EXPERIENCE_LEVELS).optional(),
  compType: z.enum(COMP_TYPES).optional(),
  domainId: optionalQueryId,
  skillId: optionalQueryId,
  cityId: optionalQueryId,
  studyFieldId: optionalQueryId,
  languageId: optionalQueryId,
  q: lineText(60).optional(),
  ...pageFields,
});
export type BrowseQuery = z.infer<typeof browseQuerySchema>;

export const mineQuerySchema = z.object({ status: z.enum(POST_STATUSES).optional(), ...pageFields });
export type MineQuery = z.infer<typeof mineQuerySchema>;

export const applicationsQuerySchema = z.object({ status: z.enum(APPLICATION_STATUSES).optional(), ...pageFields });
export type ApplicationsQuery = z.infer<typeof applicationsQuerySchema>;

export const lookupSearchQuerySchema = z.object({ q: lineText(40).optional() });

// ── Response shapes ──────────────────────────────────────────────────────

export interface LookupItem {
  id: number;
  name: string;
}
export interface CityItem extends LookupItem {
  state: string;
}
export interface OpportunityFormLookups {
  domains: LookupItem[];
  cities: CityItem[];
  perks: LookupItem[];
  studyFields: LookupItem[];
  languages: LookupItem[];
}

export interface SkillRef extends LookupItem {
  importance: SkillImportance;
}

export interface OpportunitySummary {
  id: number;
  type: OpportunityType;
  title: string;
  summary: string;
  status: PostStatus;
  primaryDomain: LookupItem;
  engagement: Engagement;
  workMode: WorkMode;
  durationMonths: number | null;
  applyBy: string;
  positions: number;
  experienceLevel: ExperienceLevel;
  compType: CompType;
  compMin: number | null;
  compMax: number | null;
  compPeriod: CompPeriod | null;
  currency: string;
  posterName: string;
  cities: CityItem[];
  skills: SkillRef[];
  createdAt: string;
  openedAt: string | null;
}

export interface MyApplication {
  id: number;
  status: ApplicationStatus;
  appliedAt: string;
}

export interface OpportunityDetail extends OpportunitySummary {
  hoursPerWeek: number | null;
  startType: StartType;
  startDate: string | null;
  minEducation: EducationLevel;
  domains: LookupItem[];
  perks: LookupItem[];
  studyFields: LookupItem[];
  languages: LookupItem[];
  responsibilities: string[];
  requirements: string[];
  niceToHave: string[];
  /** The caller's own post. */
  isMine: boolean;
  /** Null when the caller hasn't applied. */
  myApplication: MyApplication | null;
  /** Whether the caller may apply now (role, not own post, open, not past apply-by, not applied yet). */
  canApply: boolean;
}

export type ApplicationCounts = Record<ApplicationStatus, number>;

export interface MyPostSummary extends OpportunitySummary {
  applicationCounts: ApplicationCounts;
  updatedAt: string;
}

export interface ManagedOpportunity {
  post: OpportunityDetail;
  /** The editable form values, for the edit page. */
  input: OpportunityInput;
  closeReason: CloseReason | null;
  applicationCounts: ApplicationCounts;
  allowedActions: PostAction[];
  canEdit: boolean;
}

export interface ApplicationContact {
  name: string;
  email: string;
  phone: string | null;
  sharePhone: boolean;
}

export interface ApplicationView {
  id: number;
  opportunityId: number;
  status: ApplicationStatus;
  rejectReason: RejectReason | null;
  source: ApplySource;
  applicantRole: string | null;
  /** Set when the applicant has a public profile to open at /experts/[slug]. */
  profileSlug: string | null;
  appliedAt: string;
  statusChangedAt: string | null;
  consentAt: string;
  consentVersion: string;
  contact: ApplicationContact;
  allowedActions: ApplicationAction[];
}

export interface ApplicantProfile {
  applicationId: number;
  name: string;
  role: string | null;
  location: string | null;
  bio: string | null;
  skills: string[];
  contact: ApplicationContact;
}

export interface ApplyPreview {
  name: string;
  email: string;
  phone: string | null;
  phoneVerified: boolean;
  consentText: string;
  consentVersion: string;
}

export type PostCounts = Record<PostStatus, number>;

// ── State machines (the service applies them with one conditional UPDATE each) ──

export const EVENT_TYPES = [
  "CREATED",
  "UPDATED",
  "ACTIVATED",
  "PAUSED",
  "RESUMED",
  "CLOSED",
  "APPLIED",
  "SHORTLISTED",
  "HIRED",
  "REJECTED",
  "CONTACTS_VIEWED",
] as const;
export type OpportunityEventType = (typeof EVENT_TYPES)[number];

/** Post: DRAFT→OPEN, OPEN⇄PAUSED, DRAFT/OPEN/PAUSED→CLOSED. */
export const POST_TRANSITIONS: Record<PostAction, { from: readonly PostStatus[]; to: PostStatus; event: OpportunityEventType }> = {
  activate: { from: ["DRAFT"], to: "OPEN", event: "ACTIVATED" },
  pause: { from: ["OPEN"], to: "PAUSED", event: "PAUSED" },
  resume: { from: ["PAUSED"], to: "OPEN", event: "RESUMED" },
  close: { from: ["DRAFT", "OPEN", "PAUSED"], to: "CLOSED", event: "CLOSED" },
};

/** Applicant: APPLIED→SHORTLISTED→HIRED, APPLIED/SHORTLISTED→REJECTED. */
export const APPLICATION_TRANSITIONS: Record<ApplicationAction, { from: readonly ApplicationStatus[]; to: ApplicationStatus; event: OpportunityEventType }> = {
  shortlist: { from: ["APPLIED"], to: "SHORTLISTED", event: "SHORTLISTED" },
  hire: { from: ["SHORTLISTED"], to: "HIRED", event: "HIRED" },
  reject: { from: ["APPLIED", "SHORTLISTED"], to: "REJECTED", event: "REJECTED" },
};

/** Statuses a post can be edited in. */
export const EDITABLE_STATUSES: readonly PostStatus[] = ["DRAFT", "OPEN", "PAUSED"];

export const postActionsFrom = (status: PostStatus): PostAction[] => POST_ACTIONS.filter((a) => POST_TRANSITIONS[a].from.includes(status));
export const applicationActionsFrom = (status: ApplicationStatus): ApplicationAction[] =>
  APPLICATION_ACTIONS.filter((a) => APPLICATION_TRANSITIONS[a].from.includes(status));
