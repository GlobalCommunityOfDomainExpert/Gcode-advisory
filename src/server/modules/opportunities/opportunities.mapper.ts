import "server-only";
import type { ApplicationRow, Facets, FacetRow, PostRow } from "./opportunities.repository";
import {
  APPLICATION_STATUSES,
  applicationActionsFrom,
  type ApplicantProfile,
  type ApplicationContact,
  type ApplicationCounts,
  type ApplicationStatus,
  type ApplicationView,
  type ApplySource,
  type CityItem,
  type CloseReason,
  type CompPeriod,
  type CompType,
  type EducationLevel,
  type Engagement,
  type ExperienceLevel,
  type LookupItem,
  type OpportunityDetail,
  type OpportunityInput,
  type OpportunitySummary,
  type OpportunityType,
  type PostStatus,
  type RejectReason,
  type SkillImportance,
  type SkillRef,
  type StartType,
  type WorkMode,
} from "./opportunities.schemas";

// DB rows (lower-case columns) → the camelCase API shapes. Ids are numbers except user ids, which never leave the
// server here: the API addresses applicants by application id.

const iso = (d: Date | string | null | undefined): string | null => (d ? new Date(d).toISOString() : null);
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

const of = (rows: FacetRow[], id: number) => rows.filter((r) => Number(r.opportunity_id) === id);
const lookup = (r: FacetRow): LookupItem => ({ id: Number(r.id), name: r.name });
const cityOf = (r: FacetRow): CityItem => ({ id: Number(r.id), name: r.name, state: r.extra ?? "" });
const skillOf = (r: FacetRow): SkillRef => ({ id: Number(r.id), name: r.name, importance: (r.extra ?? "PREFERRED") as SkillImportance });

export function toSummary(r: PostRow, facets: Facets): OpportunitySummary {
  const id = Number(r.id);
  return {
    id,
    type: r.opportunity_type as OpportunityType,
    title: r.title,
    summary: r.summary,
    status: r.status as PostStatus,
    primaryDomain: { id: Number(r.primary_domain_id), name: r.primary_domain_name },
    engagement: r.engagement as Engagement,
    workMode: r.work_mode as WorkMode,
    durationMonths: num(r.duration_months),
    applyBy: r.apply_by,
    positions: Number(r.positions),
    experienceLevel: r.experience_level as ExperienceLevel,
    compType: r.comp_type as CompType,
    compMin: num(r.comp_min),
    compMax: num(r.comp_max),
    compPeriod: (r.comp_period ?? null) as CompPeriod | null,
    currency: r.currency,
    posterName: r.poster_name,
    cities: of(facets.cities, id).map(cityOf),
    skills: of(facets.skills, id).map(skillOf),
    createdAt: iso(r.created_at) as string,
    openedAt: iso(r.opened_at),
  };
}

function itemsOf(facets: Facets, id: number, kind: string): string[] {
  return facets.items.filter((i) => Number(i.opportunity_id) === id && i.kind === kind).map((i) => i.item_text);
}

export function toDetail(
  r: PostRow,
  facets: Facets,
  extra: Pick<OpportunityDetail, "isMine" | "myApplication" | "canApply">,
): OpportunityDetail {
  const id = Number(r.id);
  return {
    ...toSummary(r, facets),
    hoursPerWeek: num(r.hours_per_week),
    startType: r.start_type as StartType,
    startDate: r.start_date ?? null,
    minEducation: r.min_education as EducationLevel,
    domains: of(facets.domains, id).map(lookup),
    perks: of(facets.perks, id).map(lookup),
    studyFields: of(facets.studyFields, id).map(lookup),
    languages: of(facets.languages, id).map(lookup),
    responsibilities: itemsOf(facets, id, "RESPONSIBILITY"),
    requirements: itemsOf(facets, id, "REQUIREMENT"),
    niceToHave: itemsOf(facets, id, "NICE_TO_HAVE"),
    ...extra,
  };
}

/** The stored post as form values, for the edit page. */
export function toInput(d: OpportunityDetail): OpportunityInput {
  return {
    type: d.type,
    title: d.title,
    summary: d.summary,
    primaryDomainId: d.primaryDomain.id,
    engagement: d.engagement,
    workMode: d.workMode,
    hoursPerWeek: d.hoursPerWeek,
    durationMonths: d.durationMonths,
    startType: d.startType,
    startDate: d.startDate,
    applyBy: d.applyBy,
    positions: d.positions,
    experienceLevel: d.experienceLevel,
    minEducation: d.minEducation,
    compType: d.compType,
    compMin: d.compMin,
    compMax: d.compMax,
    compPeriod: d.compPeriod,
    currency: "INR",
    skills: d.skills.map((s) => ({ skillId: s.id, importance: s.importance })),
    cityIds: d.cities.map((c) => c.id),
    domainIds: d.domains.map((x) => x.id),
    perkIds: d.perks.map((x) => x.id),
    studyFieldIds: d.studyFields.map((x) => x.id),
    languageIds: d.languages.map((x) => x.id),
    responsibilities: d.responsibilities,
    requirements: d.requirements,
    niceToHave: d.niceToHave,
  };
}

export const closeReasonOf = (r: PostRow) => (r.close_reason ?? null) as CloseReason | null;

export function emptyCounts(): ApplicationCounts {
  return Object.fromEntries(APPLICATION_STATUSES.map((s) => [s, 0])) as ApplicationCounts;
}

export function countsFor(rows: { opportunity_id: number; status: string; n: number }[], id: number): ApplicationCounts {
  const counts = emptyCounts();
  for (const r of rows) {
    if (Number(r.opportunity_id) === id && r.status in counts) counts[r.status as ApplicationStatus] = Number(r.n);
  }
  return counts;
}

export function toContact(r: ApplicationRow): ApplicationContact {
  const sharePhone = r.consent_share_phone === "Y";
  return {
    name: r.contact_name,
    email: r.contact_email,
    phone: sharePhone ? (r.contact_phone ?? null) : null,
    sharePhone,
  };
}

export function toApplication(r: ApplicationRow): ApplicationView {
  const status = r.status as ApplicationStatus;
  return {
    id: Number(r.id),
    opportunityId: Number(r.opportunity_id),
    status,
    rejectReason: (r.reject_reason ?? null) as RejectReason | null,
    source: r.source as ApplySource,
    applicantRole: r.applicant_role ?? null,
    profileSlug: r.profile_slug ?? null,
    appliedAt: iso(r.applied_at) as string,
    statusChangedAt: iso(r.status_changed_at),
    consentAt: iso(r.consent_at) as string,
    consentVersion: r.consent_version,
    contact: toContact(r),
    allowedActions: applicationActionsFrom(status),
  };
}

export function toApplicantProfile(
  app: ApplicationRow,
  user: { full_name: string; role_name: string | null; location: string | null; short_bio: string | null } | null,
  skills: string[],
): ApplicantProfile {
  return {
    applicationId: Number(app.id),
    name: user?.full_name ?? app.contact_name,
    role: user?.role_name ?? app.applicant_role ?? null,
    location: user?.location ?? null,
    bio: user?.short_bio ?? null,
    skills,
    contact: toContact(app),
  };
}
