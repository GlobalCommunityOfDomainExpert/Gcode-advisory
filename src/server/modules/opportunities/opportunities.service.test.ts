import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/server/auth/session";
import {
  APPLICATION_ACTIONS,
  APPLICATION_STATUSES,
  APPLICATION_TRANSITIONS,
  CONSENT_VERSION,
  POST_ACTIONS,
  POST_STATUSES,
  POST_TRANSITIONS,
  applicationStatusBodySchema,
  applyBodySchema,
  browseQuerySchema,
  opportunityInputSchema,
  postStatusBodySchema,
  type ApplicationAction,
  type OpportunityInput,
  type PostAction,
} from "./opportunities.schemas";

// The service with its repository mocked, as Events' interest.service.test.ts does. The mock repository applies
// conditional UPDATEs the way the SQL does (only from an allowed status), so the state machine is tested end to end.

const repo = vi.hoisted(() => ({
  insertPost: vi.fn(),
  updatePost: vi.fn(),
  replaceFacets: vi.fn(),
  findPost: vi.fn(),
  findOwnedPost: vi.fn(),
  facets: vi.fn(),
  browse: vi.fn(),
  mine: vi.fn(),
  postCounts: vi.fn(),
  applicationCounts: vi.fn(),
  setPostStatus: vi.fn(),
  findMyApplication: vi.fn(),
  findContact: vi.fn(),
  insertApplication: vi.fn(),
  findApplication: vi.fn(),
  listApplications: vi.fn(),
  findOwnedApplication: vi.fn(),
  setApplicationStatus: vi.fn(),
  applicantProfile: vi.fn(),
  addEvent: vi.fn(),
  logContactsViewed: vi.fn(),
}));
const lookups = vi.hoisted(() => ({ assertUsable: vi.fn() }));
const tx = vi.hoisted(() => ({ transaction: vi.fn() }));

vi.mock("./opportunities.repository", () => ({
  opportunitiesRepository: repo,
  createOpportunitiesRepository: () => repo,
  dayBind: (day: string) => new Date(`${day}T00:00:00Z`),
}));
vi.mock("@/server/modules/lookups/lookups.service", () => ({ lookupsService: lookups }));
vi.mock("@/server/db/transaction", () => ({
  transaction: tx.transaction,
  within: () => async () => ({}),
  standalone: async () => ({}),
}));

const { opportunitiesService: svc, todayIst } = await import("./opportunities.service");

// 18 Dec 2026, 11:30 in India.
const NOW = new Date("2026-12-18T06:00:00Z");
const TODAY = "2026-12-18";

const OWNER = "0b5c1d8e-6a2f-4f6e-9a51-3f1c2b7d8e90";
const APPLICANT = "7d2e4c1a-9b3f-4a8e-b6d5-1c2f3e4a5b6c";
const as = (userId: string, role: string): SessionUser => ({ userId, role, fullName: "Someone", email: "x@y.in" });
const owner = as(OWNER, "EXPERT");
const applicant = as(APPLICANT, "FRESHER");

const emptyFacets = { cities: [], skills: [], domains: [], perks: [], studyFields: [], languages: [], items: [] };

function postRow(over: Record<string, unknown> = {}) {
  return {
    id: 7,
    owner_user_id: OWNER,
    opportunity_type: "INTERNSHIP",
    title: "Data intern",
    summary: "Help us clean and chart survey data for three months.",
    primary_domain_id: 1,
    primary_domain_name: "Technology",
    engagement: "FULL_TIME",
    work_mode: "HYBRID",
    hours_per_week: 40,
    duration_months: 3,
    start_type: "IMMEDIATE",
    start_date: null,
    apply_by: "2026-12-31",
    positions: 2,
    experience_level: "STUDENT",
    min_education: "ANY",
    comp_type: "STIPEND",
    comp_min: 10000,
    comp_max: 15000,
    comp_period: "MONTH",
    currency: "INR",
    status: "OPEN",
    close_reason: null,
    poster_name: "Asha",
    created_at: new Date("2026-12-10T10:00:00Z"),
    updated_at: new Date("2026-12-11T10:00:00Z"),
    opened_at: new Date("2026-12-11T10:00:00Z"),
    ...over,
  };
}

function appRow(over: Record<string, unknown> = {}) {
  return {
    id: 31,
    opportunity_id: 7,
    applicant_user_id: APPLICANT,
    applicant_role: "FRESHER",
    profile_slug: null,
    status: "APPLIED",
    reject_reason: null,
    source: "BROWSE",
    applied_at: new Date("2026-12-15T10:00:00Z"),
    status_changed_at: null,
    consent_at: new Date("2026-12-15T10:00:00Z"),
    consent_version: CONSENT_VERSION,
    consent_share_phone: "N",
    contact_name: "Ravi",
    contact_email: "ravi@x.in",
    contact_phone: null,
    ...over,
  };
}

function input(over: Partial<OpportunityInput> = {}): OpportunityInput {
  return {
    type: "INTERNSHIP",
    title: "Data intern",
    summary: "Help us clean and chart survey data for three months.",
    primaryDomainId: 1,
    engagement: "FULL_TIME",
    workMode: "HYBRID",
    hoursPerWeek: 40,
    durationMonths: 3,
    startType: "IMMEDIATE",
    startDate: null,
    applyBy: "2026-12-31",
    positions: 2,
    experienceLevel: "STUDENT",
    minEducation: "ANY",
    compType: "STIPEND",
    compMin: 10000,
    compMax: 15000,
    compPeriod: "MONTH",
    currency: "INR",
    skills: [{ skillId: 11, importance: "REQUIRED" }],
    cityIds: [3],
    domainIds: [],
    perkIds: [],
    studyFieldIds: [],
    languageIds: [],
    responsibilities: ["Clean the data"],
    requirements: [],
    niceToHave: [],
    ...over,
  };
}

const applyBody = (over: Record<string, unknown> = {}) =>
  applyBodySchema.parse({ consent: true, consentVersion: CONSENT_VERSION, sharePhone: false, ...over });

// The status the mocked DB row is in; conditional UPDATEs only succeed from an allowed status, like the SQL.
let postStatus = "OPEN";
let appStatus = "APPLIED";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => vi.useRealTimers());

beforeEach(() => {
  vi.clearAllMocks();
  postStatus = "OPEN";
  appStatus = "APPLIED";
  tx.transaction.mockImplementation(async (work: (t: unknown) => unknown) => work({}));
  lookups.assertUsable.mockResolvedValue(undefined);
  repo.findPost.mockImplementation(async () => postRow({ status: postStatus }));
  repo.findOwnedPost.mockImplementation(async (_id: number, uid: string) => (uid === OWNER ? postRow({ status: postStatus }) : null));
  repo.facets.mockResolvedValue(emptyFacets);
  repo.applicationCounts.mockResolvedValue([]);
  repo.insertPost.mockResolvedValue(7);
  repo.updatePost.mockImplementation(async (_id: number, _uid: string, _in: unknown, editable: readonly string[]) => editable.includes(postStatus));
  repo.setPostStatus.mockImplementation(async (_id: number, _uid: string, from: readonly string[], to: string) => {
    if (!from.includes(postStatus)) return false;
    postStatus = to;
    return true;
  });
  repo.findMyApplication.mockResolvedValue(null);
  repo.findContact.mockResolvedValue({ full_name: "Ravi", email: "ravi@x.in", phone: "+919876543210", is_phone_verified: "N" });
  repo.insertApplication.mockResolvedValue(31);
  repo.findOwnedApplication.mockImplementation(async (_id: number, _appId: number, uid: string) =>
    uid === OWNER ? appRow({ status: appStatus }) : null,
  );
  repo.setApplicationStatus.mockImplementation(async (p: { from: readonly string[]; to: string }) => {
    if (!p.from.includes(appStatus)) return false;
    appStatus = p.to;
    return true;
  });
  repo.listApplications.mockResolvedValue({ rows: [appRow()], total: 1 });
  repo.applicantProfile.mockResolvedValue({ user: { full_name: "Ravi", role_name: "FRESHER", location: "Pune", short_bio: null }, skills: ["SQL"] });
});

it("today is the Indian calendar day", () => {
  expect(todayIst()).toBe(TODAY);
  expect(todayIst(Date.parse("2026-12-18T19:00:00Z"))).toBe("2026-12-19"); // 00:30 IST next day
});

// ── Roles ─────────────────────────────────────────────────────────────────

describe("roles", () => {
  it.each(["EXPERT", "BUSINESS", "STARTUP", "INSTITUTION"])("%s can post", async (role) => {
    await svc.create(input(), as(OWNER, role));
    expect(repo.insertPost).toHaveBeenCalledWith(OWNER, expect.objectContaining({ title: "Data intern" }));
  });

  it.each(["FRESHER", "ADMIN", "INVESTOR", "NONE"])("%s can't post or manage", async (role) => {
    const u = as(OWNER, role);
    await expect(svc.create(input(), u)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.manage(7, u)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.mine({ limit: 25, offset: 0 }, u)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.setStatus(7, { action: "pause" }, u)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.applications(7, { limit: 25, offset: 0 }, u)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(repo.insertPost).not.toHaveBeenCalled();
    expect(repo.setPostStatus).not.toHaveBeenCalled();
  });

  it.each(["ADMIN", "INVESTOR", "NONE"])("%s can't apply", async (role) => {
    await expect(svc.apply(7, applyBody(), as(APPLICANT, role))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.applyPreview(7, as(APPLICANT, role))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(repo.insertApplication).not.toHaveBeenCalled();
  });

  it.each(["FRESHER", "EXPERT", "BUSINESS", "INSTITUTION"])("%s can apply to someone else's post", async (role) => {
    await svc.apply(7, applyBody(), as(APPLICANT, role));
    expect(repo.insertApplication).toHaveBeenCalled();
  });

  it("detail says whether the caller may apply", async () => {
    expect((await svc.detail(7, applicant)).canApply).toBe(true);
    expect((await svc.detail(7, as(APPLICANT, "INVESTOR"))).canApply).toBe(false);
    expect((await svc.detail(7, owner)).canApply).toBe(false);
  });
});

// ── Ownership: someone else's post or applicant is a 404 ─────────────────

describe("ownership", () => {
  const stranger = as("11111111-2222-4333-8444-555555555555", "BUSINESS");

  it("every manage call 404s for another poster, with no write", async () => {
    await expect(svc.manage(7, stranger)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.update(7, input(), stranger)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.setStatus(7, { action: "pause" }, stranger)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.applications(7, { limit: 25, offset: 0 }, stranger)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.setApplicationStatus(7, 31, { action: "shortlist" }, stranger)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.applicantProfile(7, 31, stranger)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(repo.updatePost).not.toHaveBeenCalled();
    expect(repo.setPostStatus).not.toHaveBeenCalled();
    expect(repo.setApplicationStatus).not.toHaveBeenCalled();
    expect(repo.listApplications).not.toHaveBeenCalled();
    expect(repo.addEvent).not.toHaveBeenCalled();
  });

  it("queries are scoped to the session's user id, never one from the request", async () => {
    await svc.manage(7, owner);
    expect(repo.findOwnedPost).toHaveBeenCalledWith(7, OWNER);
    await svc.setApplicationStatus(7, 31, { action: "shortlist" }, owner);
    expect(repo.setApplicationStatus).toHaveBeenCalledWith(expect.objectContaining({ opportunityId: 7, appId: 31, ownerId: OWNER }));
  });

  it("a missing post is a 404", async () => {
    repo.findPost.mockResolvedValue(null);
    await expect(svc.detail(99, applicant)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.apply(99, applyBody(), applicant)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it.each(["DRAFT", "PAUSED", "CLOSED"])("a %s post is hidden from others who haven't applied", async (status) => {
    postStatus = status;
    await expect(svc.detail(7, applicant)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await svc.detail(7, owner)).isMine).toBe(true);
  });

  it("someone who applied still sees a paused post, with their application", async () => {
    postStatus = "PAUSED";
    repo.findMyApplication.mockResolvedValue(appRow({ status: "SHORTLISTED" }));
    const d = await svc.detail(7, applicant);
    expect(d.myApplication).toEqual({ id: 31, status: "SHORTLISTED", appliedAt: "2026-12-15T10:00:00.000Z" });
    expect(d.canApply).toBe(false);
  });
});

// ── Post state machine ───────────────────────────────────────────────────

describe("post transitions", () => {
  const cases = POST_STATUSES.flatMap((from) => POST_ACTIONS.map((action) => [from, action] as const));

  it.each(cases)("%s → %s", async (from, action: PostAction) => {
    postStatus = from;
    const t = POST_TRANSITIONS[action];
    const body = action === "close" ? { action, closeReason: "FILLED" as const } : { action };
    if (t.from.includes(from)) {
      const res = await svc.setStatus(7, body, owner);
      expect(res.post.status).toBe(t.to);
      expect(repo.addEvent).toHaveBeenCalledWith(expect.objectContaining({ opportunityId: 7, actorId: OWNER, type: t.event }));
    } else {
      await expect(svc.setStatus(7, body, owner)).rejects.toMatchObject({ code: "CONFLICT" });
      expect(repo.addEvent).not.toHaveBeenCalled();
      expect(postStatus).toBe(from);
    }
  });

  it("the allowed transitions are exactly the plan's", () => {
    expect(POST_TRANSITIONS).toMatchObject({
      activate: { from: ["DRAFT"], to: "OPEN" },
      pause: { from: ["OPEN"], to: "PAUSED" },
      resume: { from: ["PAUSED"], to: "OPEN" },
      close: { from: ["DRAFT", "OPEN", "PAUSED"], to: "CLOSED" },
    });
  });

  it("close stores the reason with the audit row", async () => {
    await svc.setStatus(7, { action: "close", closeReason: "CANCELLED" }, owner);
    expect(repo.setPostStatus).toHaveBeenCalledWith(7, OWNER, ["DRAFT", "OPEN", "PAUSED"], "CLOSED", "CANCELLED");
    expect(repo.addEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "CLOSED", detail: "CANCELLED" }));
  });

  it.each(["activate", "resume"] as const)("%s is refused once the apply-by day has passed", async (action) => {
    postStatus = action === "activate" ? "DRAFT" : "PAUSED";
    repo.findOwnedPost.mockResolvedValue(postRow({ status: postStatus, apply_by: "2026-12-17" }));
    await expect(svc.setStatus(7, { action }, owner)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(repo.setPostStatus).not.toHaveBeenCalled();
  });

  it("the review page lists only the actions allowed now", async () => {
    postStatus = "OPEN";
    expect((await svc.manage(7, owner)).allowedActions).toEqual(["pause", "close"]);
    postStatus = "CLOSED";
    const m = await svc.manage(7, owner);
    expect(m.allowedActions).toEqual([]);
    expect(m.canEdit).toBe(false);
  });
});

// ── Create and edit ──────────────────────────────────────────────────────

describe("create and edit", () => {
  it("create writes the post, its facets and a CREATED row in one transaction", async () => {
    await svc.create(input(), owner);
    expect(tx.transaction).toHaveBeenCalledTimes(1);
    expect(repo.replaceFacets).toHaveBeenCalledWith(7, expect.objectContaining({ cityIds: [3] }));
    expect(repo.addEvent).toHaveBeenCalledWith({ opportunityId: 7, actorId: OWNER, type: "CREATED" });
  });

  it("refuses an apply-by day in the past", async () => {
    await expect(svc.create(input({ applyBy: "2026-12-17" }), owner)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(svc.update(7, input({ applyBy: "2026-12-17" }), owner)).rejects.toMatchObject({ code: "VALIDATION" });
    expect(repo.insertPost).not.toHaveBeenCalled();
  });

  it("unknown or unapproved lookup ids are refused before anything is written", async () => {
    const { AppError } = await import("@/server/http/errors");
    lookups.assertUsable.mockRejectedValue(new AppError("VALIDATION", "Some choices are unknown", { skills: [99] }));
    await expect(svc.create(input(), owner)).rejects.toMatchObject({ code: "VALIDATION", details: { skills: [99] } });
    expect(tx.transaction).not.toHaveBeenCalled();
  });

  it.each(["DRAFT", "OPEN", "PAUSED"])("a %s post can be edited; facets are replaced", async (status) => {
    postStatus = status;
    await svc.update(7, input({ cityIds: [4, 5] }), owner);
    expect(repo.updatePost).toHaveBeenCalledWith(7, OWNER, expect.any(Object), ["DRAFT", "OPEN", "PAUSED"]);
    expect(repo.replaceFacets).toHaveBeenCalledWith(7, expect.objectContaining({ cityIds: [4, 5] }));
    expect(repo.addEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "UPDATED" }));
  });

  it("a closed post can't be edited (409)", async () => {
    postStatus = "CLOSED";
    await expect(svc.update(7, input(), owner)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(repo.updatePost).not.toHaveBeenCalled();
  });

  it("a post closed between the read and the write is a 409, and nothing else is written", async () => {
    repo.updatePost.mockResolvedValue(false);
    await expect(svc.update(7, input(), owner)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(repo.replaceFacets).not.toHaveBeenCalled();
    expect(repo.addEvent).not.toHaveBeenCalled();
  });
});

// ── Applicant pipeline ───────────────────────────────────────────────────

describe("application transitions", () => {
  const cases = APPLICATION_STATUSES.flatMap((from) => APPLICATION_ACTIONS.map((action) => [from, action] as const));

  it.each(cases)("%s → %s", async (from, action: ApplicationAction) => {
    appStatus = from;
    const t = APPLICATION_TRANSITIONS[action];
    const body = action === "reject" ? { action, rejectReason: "SKILLS_MISMATCH" as const } : { action };
    if (t.from.includes(from)) {
      const res = await svc.setApplicationStatus(7, 31, body, owner);
      expect(res.status).toBe(t.to);
      expect(repo.addEvent).toHaveBeenCalledWith(expect.objectContaining({ applicationId: 31, type: t.event }));
    } else {
      await expect(svc.setApplicationStatus(7, 31, body, owner)).rejects.toMatchObject({ code: "CONFLICT" });
      expect(repo.addEvent).not.toHaveBeenCalled();
    }
  });

  it("the allowed transitions are exactly the plan's", () => {
    expect(APPLICATION_TRANSITIONS).toMatchObject({
      shortlist: { from: ["APPLIED"], to: "SHORTLISTED" },
      hire: { from: ["SHORTLISTED"], to: "HIRED" },
      reject: { from: ["APPLIED", "SHORTLISTED"], to: "REJECTED" },
    });
  });

  it("an applicant of another post is a 404", async () => {
    repo.findOwnedApplication.mockResolvedValue(null);
    await expect(svc.setApplicationStatus(7, 999, { action: "shortlist" }, owner)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("the list carries the shared contacts, phone only when opted in, and logs CONTACTS_VIEWED", async () => {
    repo.listApplications.mockResolvedValue({
      rows: [appRow(), appRow({ id: 32, consent_share_phone: "Y", contact_phone: "+911234567890" })],
      total: 2,
    });
    const { items, total } = await svc.applications(7, { limit: 25, offset: 0 }, owner);
    expect(total).toBe(2);
    expect(items[0].contact).toEqual({ name: "Ravi", email: "ravi@x.in", phone: null, sharePhone: false });
    expect(items[1].contact.phone).toBe("+911234567890");
    expect(items[0]).not.toHaveProperty("applicantUserId");
    expect(repo.logContactsViewed).toHaveBeenCalledWith(7, OWNER, new Date("2026-12-17T18:30:00Z"));
  });

  it("an applicant's profile is addressed by application id", async () => {
    const p = await svc.applicantProfile(7, 31, owner);
    expect(repo.applicantProfile).toHaveBeenCalledWith(APPLICANT);
    expect(p).toMatchObject({ applicationId: 31, name: "Ravi", skills: ["SQL"] });
  });
});

// ── Applying ─────────────────────────────────────────────────────────────

describe("apply", () => {
  it("applies with the session's id; contacts come from the account, not the body", async () => {
    const body = { ...applyBody({ sharePhone: true }), email: "spoof@evil.in", name: "Spoof" } as ReturnType<typeof applyBody>;
    const res = await svc.apply(7, body, applicant);
    expect(repo.findContact).toHaveBeenCalledWith(APPLICANT);
    expect(repo.insertApplication).toHaveBeenCalledWith({
      opportunityId: 7,
      userId: APPLICANT,
      today: new Date(`${TODAY}T00:00:00Z`),
      consentVersion: CONSENT_VERSION,
      sharePhone: true,
      source: "BROWSE",
    });
    expect(JSON.stringify(repo.insertApplication.mock.calls[0][0])).not.toContain("spoof");
    expect(repo.addEvent).toHaveBeenCalledWith({ opportunityId: 7, applicationId: 31, actorId: APPLICANT, type: "APPLIED", detail: "BROWSE" });
    expect(tx.transaction).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({ status: "APPLIED" });
  });

  it("refuses your own post (403)", async () => {
    await expect(svc.apply(7, applyBody(), as(OWNER, "FRESHER"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(svc.applyPreview(7, as(OWNER, "EXPERT"))).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(repo.insertApplication).not.toHaveBeenCalled();
  });

  it("a second apply is a 409 (unique constraint)", async () => {
    repo.insertApplication.mockResolvedValue("duplicate");
    await expect(svc.apply(7, applyBody(), applicant)).rejects.toMatchObject({ code: "CONFLICT", message: "You've already applied" });
    expect(repo.addEvent).not.toHaveBeenCalled();
  });

  it("a post closed between the read and the insert is a 409", async () => {
    repo.insertApplication.mockResolvedValue("closed");
    await expect(svc.apply(7, applyBody(), applicant)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(repo.addEvent).not.toHaveBeenCalled();
  });

  it("a draft is a 404; a paused or closed post is a 409", async () => {
    postStatus = "DRAFT";
    await expect(svc.apply(7, applyBody(), applicant)).rejects.toMatchObject({ code: "NOT_FOUND" });
    for (const s of ["PAUSED", "CLOSED"]) {
      postStatus = s;
      await expect(svc.apply(7, applyBody(), applicant)).rejects.toMatchObject({ code: "CONFLICT" });
    }
    expect(repo.insertApplication).not.toHaveBeenCalled();
  });

  it("a post past its apply-by day is a 409; the apply-by day itself is still open", async () => {
    repo.findPost.mockResolvedValue(postRow({ apply_by: "2026-12-17" }));
    await expect(svc.apply(7, applyBody(), applicant)).rejects.toMatchObject({ code: "CONFLICT" });
    repo.findPost.mockResolvedValue(postRow({ apply_by: TODAY }));
    await expect(svc.apply(7, applyBody(), applicant)).resolves.toMatchObject({ id: 31 });
  });

  it("an outdated consent version is a 409", async () => {
    await expect(svc.apply(7, applyBody({ consentVersion: "2026-01-01" }), applicant)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(tx.transaction).not.toHaveBeenCalled();
  });

  it("missing consent is refused even if it slipped past the schema", async () => {
    const body = { ...applyBody(), consent: false } as unknown as ReturnType<typeof applyBody>;
    await expect(svc.apply(7, body, applicant)).rejects.toMatchObject({ code: "VALIDATION" });
    expect(repo.insertApplication).not.toHaveBeenCalled();
  });

  it("sharing a phone needs one on the account", async () => {
    repo.findContact.mockResolvedValue({ full_name: "Ravi", email: "ravi@x.in", phone: null, is_phone_verified: "N" });
    await expect(svc.apply(7, applyBody({ sharePhone: true }), applicant)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(svc.apply(7, applyBody({ sharePhone: false }), applicant)).resolves.toBeTruthy();
  });

  it("the preview shows exactly what will be shared and the current consent version", async () => {
    const p = await svc.applyPreview(7, applicant);
    expect(p).toMatchObject({ name: "Ravi", email: "ravi@x.in", phone: "+919876543210", phoneVerified: false, consentVersion: CONSENT_VERSION });
    expect(p.consentText.length).toBeGreaterThan(20);
  });

  it("the preview is a 409 once applied", async () => {
    repo.findMyApplication.mockResolvedValue(appRow());
    await expect(svc.applyPreview(7, applicant)).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

// ── Browse ───────────────────────────────────────────────────────────────

it("browse asks for open posts as of today's Indian day", async () => {
  repo.browse.mockResolvedValue({ rows: [postRow()], total: 1 });
  const q = browseQuerySchema.parse({ cityId: "3" });
  const res = await svc.browse(q);
  expect(repo.browse).toHaveBeenCalledWith(q, new Date(`${TODAY}T00:00:00Z`));
  expect(res.items[0]).toMatchObject({ id: 7, title: "Data intern", primaryDomain: { id: 1, name: "Technology" } });
  expect(res.items[0]).not.toHaveProperty("ownerUserId");
});

// ── zod contract ─────────────────────────────────────────────────────────

describe("opportunityInputSchema", () => {
  const raw = (over: Record<string, unknown> = {}) => ({ ...input(), ...over });
  const fails = (over: Record<string, unknown>, path: string) => {
    const r = opportunityInputSchema.safeParse(raw(over));
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues.map((i) => i.path.join("."))).toContain(path);
  };

  it("accepts a complete post and defaults the currency", () => {
    const { currency: _drop, ...rest } = raw();
    void _drop;
    expect(opportunityInputSchema.parse(rest).currency).toBe("INR");
  });

  it("strips control characters and collapses spaces in one-line text", () => {
    const r = opportunityInputSchema.parse(raw({ title: "  Data\u0000 \n intern  ", responsibilities: ["Clean\tthe   data"] }));
    expect(r.title).toBe("Data intern");
    expect(r.responsibilities).toEqual(["Clean the data"]);
  });

  it("enforces lengths and counts", () => {
    fails({ title: "x".repeat(121) }, "title");
    fails({ title: "Dev" }, "title");
    fails({ summary: "short" }, "summary");
    fails({ responsibilities: ["x".repeat(201)] }, "responsibilities.0");
    fails({ requirements: Array.from({ length: 11 }, (_, i) => `req ${i}`) }, "requirements");
    fails({ skills: Array.from({ length: 16 }, (_, i) => ({ skillId: i + 1, importance: "REQUIRED" })) }, "skills");
    fails({ skills: [] }, "skills");
    fails({ positions: 0 }, "positions");
    fails({ cityIds: [3, 3] }, "cityIds");
  });

  it("rejects values outside the enums", () => {
    fails({ type: "GIG" }, "type");
    fails({ workMode: "SPACE" }, "workMode");
    fails({ experienceLevel: "10_PLUS" }, "experienceLevel");
  });

  it("the pay type must fit the post type", () => {
    fails({ type: "JOB", compType: "STIPEND", durationMonths: null }, "compType");
    expect(opportunityInputSchema.safeParse(raw({ type: "JOB", compType: "SALARY", compPeriod: "YEAR", durationMonths: null })).success).toBe(true);
  });

  it("unpaid has no amounts; paid needs one, min ≤ max, and a fitting period", () => {
    fails({ compType: "UNPAID", compMin: 100 }, "compType");
    expect(opportunityInputSchema.safeParse(raw({ compType: "UNPAID", compMin: null, compMax: null, compPeriod: null })).success).toBe(true);
    fails({ compMin: null, compMax: null }, "compMin");
    fails({ compMin: 20000, compMax: 10000 }, "compMax");
    fails({ compPeriod: "YEAR" }, "compPeriod");
  });

  it("a start date only with ON_DATE, and not before the apply-by day", () => {
    fails({ startType: "ON_DATE", startDate: null }, "startDate");
    fails({ startType: "IMMEDIATE", startDate: "2027-01-10" }, "startDate");
    fails({ startType: "ON_DATE", startDate: "2026-12-20" }, "startDate");
    expect(opportunityInputSchema.safeParse(raw({ startType: "ON_DATE", startDate: "2027-01-10" })).success).toBe(true);
  });

  it("rejects impossible dates", () => {
    fails({ applyBy: "2027-02-30" }, "applyBy");
    fails({ applyBy: "31/12/2026" }, "applyBy");
  });

  it("internships and projects need a duration; jobs may omit it", () => {
    fails({ durationMonths: null }, "durationMonths");
    fails({ durationMonths: 25 }, "durationMonths");
  });

  it("cities are required unless the post is remote", () => {
    fails({ cityIds: [] }, "cityIds");
    expect(opportunityInputSchema.safeParse(raw({ workMode: "REMOTE", cityIds: [] })).success).toBe(true);
  });

  it("skills: at least one required, none twice", () => {
    fails({ skills: [{ skillId: 1, importance: "PREFERRED" }] }, "skills");
    fails({ skills: [{ skillId: 1, importance: "REQUIRED" }, { skillId: 1, importance: "PREFERRED" }] }, "skills");
  });

  it("the main domain isn't repeated in the extra domains", () => {
    fails({ domainIds: [1] }, "domainIds");
  });
});

describe("request bodies and queries", () => {
  it("apply needs consent: true and a version; sharePhone and source default", () => {
    expect(applyBodySchema.safeParse({ consentVersion: CONSENT_VERSION }).success).toBe(false);
    expect(applyBodySchema.safeParse({ consent: false, consentVersion: CONSENT_VERSION }).success).toBe(false);
    expect(applyBodySchema.safeParse({ consent: true }).success).toBe(false);
    expect(applyBodySchema.parse({ consent: true, consentVersion: CONSENT_VERSION })).toEqual({
      consent: true,
      consentVersion: CONSENT_VERSION,
      sharePhone: false,
      source: "BROWSE",
    });
  });

  it("closing needs a reason; other actions take none", () => {
    expect(postStatusBodySchema.safeParse({ action: "close" }).success).toBe(false);
    expect(postStatusBodySchema.safeParse({ action: "pause", closeReason: "FILLED" }).success).toBe(false);
    expect(postStatusBodySchema.safeParse({ action: "archive" }).success).toBe(false);
    expect(postStatusBodySchema.safeParse({ action: "close", closeReason: "FILLED" }).success).toBe(true);
  });

  it("rejecting needs a reason; other actions take none", () => {
    expect(applicationStatusBodySchema.safeParse({ action: "reject" }).success).toBe(false);
    expect(applicationStatusBodySchema.safeParse({ action: "hire", rejectReason: "OTHER" }).success).toBe(false);
    expect(applicationStatusBodySchema.safeParse({ action: "reject", rejectReason: "OTHER" }).success).toBe(true);
  });

  it("browse coerces ids, caps the page length and rejects bad enums", () => {
    expect(browseQuerySchema.parse({ skillId: "12", limit: "10" })).toMatchObject({ skillId: 12, limit: 10, offset: 0 });
    expect(browseQuerySchema.safeParse({ limit: "51" }).success).toBe(false);
    expect(browseQuerySchema.safeParse({ cityId: "abc" }).success).toBe(false);
    expect(browseQuerySchema.safeParse({ type: "GIG" }).success).toBe(false);
    expect(browseQuerySchema.parse({ q: " 50%\u0007 off " }).q).toBe("50% off");
  });
});
