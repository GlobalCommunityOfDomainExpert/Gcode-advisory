import type { BadgeTone } from "@/components/atoms/badge";
import type {
  ApplicationAction,
  ApplicationStatus,
  CloseReason,
  CompPeriod,
  CompType,
  EducationLevel,
  Engagement,
  ExperienceLevel,
  OpportunitySummary,
  OpportunityType,
  PostAction,
  PostStatus,
  RejectReason,
  StartType,
  WorkMode,
} from "@/server/modules/opportunities/opportunities.schemas";

// How each enum reads in the UI, and the badge colour of each status (as src/lib/booking/status.ts does for bookings).

export const TYPE_LABEL: Record<OpportunityType, string> = { JOB: "Job", INTERNSHIP: "Internship", PROJECT: "Project" };
export const ENGAGEMENT_LABEL: Record<Engagement, string> = { FULL_TIME: "Full time", PART_TIME: "Part time" };
export const WORK_MODE_LABEL: Record<WorkMode, string> = { ONSITE: "On-site", REMOTE: "Remote", HYBRID: "Hybrid" };
export const START_LABEL: Record<StartType, string> = { IMMEDIATE: "Immediately", ON_DATE: "On a date", FLEXIBLE: "Flexible" };
export const EXPERIENCE_LABEL: Record<ExperienceLevel, string> = {
  STUDENT: "Student",
  FRESHER: "Fresher",
  "0_2": "0–2 years",
  "2_5": "2–5 years",
  "5_PLUS": "5+ years",
};
export const EDUCATION_LABEL: Record<EducationLevel, string> = {
  ANY: "Any",
  HIGH_SCHOOL: "High school",
  DIPLOMA: "Diploma",
  BACHELORS: "Bachelor’s",
  MASTERS: "Master’s",
  DOCTORATE: "Doctorate",
};
export const COMP_LABEL: Record<CompType, string> = {
  UNPAID: "Unpaid",
  STIPEND: "Stipend",
  SALARY: "Salary",
  FIXED_BUDGET: "Fixed budget",
  HOURLY_RATE: "Hourly rate",
};
export const PERIOD_LABEL: Record<CompPeriod, string> = { HOUR: "per hour", MONTH: "per month", YEAR: "per year", ONE_TIME: "in total" };

export const POST_STATUS_LABEL: Record<PostStatus, string> = { DRAFT: "Draft", OPEN: "Open", PAUSED: "Paused", CLOSED: "Closed" };
export const POST_STATUS_TONE: Record<PostStatus, BadgeTone> = { DRAFT: "neutral", OPEN: "success", PAUSED: "warning", CLOSED: "danger" };
export const POST_ACTION_LABEL: Record<PostAction, string> = { activate: "Publish", pause: "Pause", resume: "Resume", close: "Close" };
export const CLOSE_REASON_LABEL: Record<CloseReason, string> = { FILLED: "Positions filled", CANCELLED: "No longer needed", OTHER: "Other" };

export const APPLICATION_STATUS_LABEL: Record<ApplicationStatus, string> = {
  APPLIED: "New",
  SHORTLISTED: "Shortlisted",
  HIRED: "Hired",
  REJECTED: "Not selected",
};
export const APPLICATION_STATUS_TONE: Record<ApplicationStatus, BadgeTone> = {
  APPLIED: "primary",
  SHORTLISTED: "warning",
  HIRED: "success",
  REJECTED: "danger",
};
export const APPLICATION_ACTION_LABEL: Record<ApplicationAction, string> = { shortlist: "Shortlist", hire: "Hire", reject: "Reject" };
export const REJECT_REASON_LABEL: Record<RejectReason, string> = {
  SKILLS_MISMATCH: "Skills don’t match",
  EXPERIENCE_MISMATCH: "Experience doesn’t match",
  POSITION_FILLED: "Position filled",
  NOT_AVAILABLE: "Not available when needed",
  OTHER: "Other",
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;

/** "₹10,000–₹15,000 per month", "Up to ₹500 per hour", "Unpaid". */
export function payText(p: Pick<OpportunitySummary, "compType" | "compMin" | "compMax" | "compPeriod">): string {
  if (p.compType === "UNPAID") return "Unpaid";
  const period = p.compPeriod ? ` ${PERIOD_LABEL[p.compPeriod]}` : "";
  if (p.compMin !== null && p.compMax !== null && p.compMin !== p.compMax) return `${inr(p.compMin)}–${inr(p.compMax)}${period}`;
  if (p.compMin !== null && p.compMax === null) return `From ${inr(p.compMin)}${period}`;
  if (p.compMin === null && p.compMax !== null) return `Up to ${inr(p.compMax)}${period}`;
  return `${inr((p.compMin ?? p.compMax) as number)}${period}`;
}

/** "18 Dec 2026" for a calendar day ("YYYY-MM-DD"), without shifting it through a time zone. */
export function dayText(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "Bengaluru, Pune +2" or "Remote". */
export function placeText(p: Pick<OpportunitySummary, "workMode" | "cities">): string {
  if (p.cities.length === 0) return WORK_MODE_LABEL[p.workMode];
  const names = p.cities.slice(0, 2).map((c) => c.name).join(", ");
  const more = p.cities.length > 2 ? ` +${p.cities.length - 2}` : "";
  return `${names}${more} · ${WORK_MODE_LABEL[p.workMode]}`;
}
