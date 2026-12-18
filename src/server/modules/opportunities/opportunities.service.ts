import "server-only";
import type { SessionUser } from "@/server/auth/session";
import { transaction, within } from "@/server/db/transaction";
import { AppError } from "@/server/http/errors";
import { lookupsService } from "@/server/modules/lookups/lookups.service";
import {
  closeReasonOf,
  countsFor,
  toApplicantProfile,
  toApplication,
  toDetail,
  toInput,
  toSummary,
} from "./opportunities.mapper";
import {
  createOpportunitiesRepository,
  opportunitiesRepository as repo,
  dayBind,
  type FacetKind,
  type PostRow,
} from "./opportunities.repository";
import {
  APPLICATION_TRANSITIONS,
  CONSENT_TEXT,
  CONSENT_VERSION,
  EDITABLE_STATUSES,
  POST_STATUSES,
  POST_TRANSITIONS,
  canApply,
  canPost,
  postActionsFrom,
  type ApplicantProfile,
  type ApplicationStatusBody,
  type ApplicationView,
  type ApplicationsQuery,
  type ApplyBody,
  type ApplyPreview,
  type BrowseQuery,
  type ManagedOpportunity,
  type MineQuery,
  type MyApplication,
  type MyPostSummary,
  type OpportunityDetail,
  type OpportunityInput,
  type OpportunitySummary,
  type PostCounts,
  type PostStatus,
  type PostStatusBody,
} from "./opportunities.schemas";

// Rules for posting, browsing, applying and the applicant pipeline. Identity and role always come from the session
// user; someone else's post or applicant is a 404; every state change is one conditional UPDATE (zero rows → 409),
// written with its audit row in one transaction.

const IST_OFFSET_MS = 330 * 60 * 1000;

/** Today's calendar day in India ("YYYY-MM-DD"): apply-by days are Indian days. */
export function todayIst(now: number = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The instant today began in India, for "once per day". */
const istDayStart = (now: number = Date.now()) => new Date(Date.parse(`${todayIst(now)}T00:00:00Z`) - IST_OFFSET_MS);

const sameUser = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const CARD_FACETS: FacetKind[] = ["cities", "skills"];
const ALL_FACETS: (FacetKind | "items")[] = ["cities", "skills", "domains", "perks", "studyFields", "languages", "items"];

function requirePoster(user: SessionUser): void {
  if (!canPost(user.role)) throw AppError.forbidden("Only experts, businesses and institutions can post opportunities");
}

function requireApplicant(user: SessionUser): void {
  if (!canApply(user.role)) throw AppError.forbidden("Your account can't apply to opportunities");
}

function assertApplyByAhead(applyBy: string): void {
  if (applyBy < todayIst()) {
    throw new AppError("VALIDATION", "The apply-by date is in the past", { applyBy: ["Pick today or a later day"] });
  }
}

async function ownedPost(id: number, user: SessionUser): Promise<PostRow> {
  const post = await repo.findOwnedPost(id, user.userId);
  if (!post) throw AppError.notFound("Opportunity");
  return post;
}

async function managed(post: PostRow): Promise<ManagedOpportunity> {
  const id = Number(post.id);
  const [facets, counts] = await Promise.all([repo.facets([id], ALL_FACETS), repo.applicationCounts([id])]);
  const detail = toDetail(post, facets, { isMine: true, myApplication: null, canApply: false });
  const status = post.status as PostStatus;
  return {
    post: detail,
    input: toInput(detail),
    closeReason: closeReasonOf(post),
    applicationCounts: countsFor(counts, id),
    allowedActions: postActionsFrom(status),
    canEdit: EDITABLE_STATUSES.includes(status),
  };
}

/**
 * The post an applicant is about to apply to, with the checks that come before consent: a post they can't see is a
 * 404, their own is a 403, one no longer taking applications is a 409.
 */
async function applicablePost(id: number, user: SessionUser, r = repo): Promise<PostRow> {
  const post = await r.findPost(id);
  if (!post) throw AppError.notFound("Opportunity");
  const mine = sameUser(post.owner_user_id, user.userId);
  if (mine) throw AppError.forbidden("You can't apply to your own post");
  if (post.status === "DRAFT") throw AppError.notFound("Opportunity");
  if (post.status !== "OPEN" || post.apply_by < todayIst()) {
    throw new AppError("CONFLICT", "This opportunity is no longer taking applications");
  }
  return post;
}

const myApplicationOf = (a: { id: number; status: string; applied_at: Date }): MyApplication => ({
  id: Number(a.id),
  status: a.status as MyApplication["status"],
  appliedAt: new Date(a.applied_at).toISOString(),
});

export const opportunitiesService = {
  // ── Poster ───────────────────────────────────────────────────────────

  /** A new DRAFT with all its facets, in one transaction. */
  async create(input: OpportunityInput, user: SessionUser): Promise<ManagedOpportunity> {
    requirePoster(user);
    assertApplyByAhead(input.applyBy);
    await lookupsService.assertUsable(input);
    const id = await transaction(async (tx) => {
      const r = createOpportunitiesRepository(within(tx));
      const newId = await r.insertPost(user.userId, input);
      await r.replaceFacets(newId, input);
      await r.addEvent({ opportunityId: newId, actorId: user.userId, type: "CREATED" });
      return newId;
    });
    return managed(await ownedPost(id, user));
  },

  /** Edits a DRAFT, OPEN or PAUSED post; junction rows and items are replaced in the same transaction. */
  async update(id: number, input: OpportunityInput, user: SessionUser): Promise<ManagedOpportunity> {
    requirePoster(user);
    const post = await ownedPost(id, user);
    if (!EDITABLE_STATUSES.includes(post.status as PostStatus)) throw new AppError("CONFLICT", "A closed post can't be edited");
    assertApplyByAhead(input.applyBy);
    await lookupsService.assertUsable(input);
    await transaction(async (tx) => {
      const r = createOpportunitiesRepository(within(tx));
      if (!(await r.updatePost(id, user.userId, input, EDITABLE_STATUSES))) {
        throw new AppError("CONFLICT", "This post changed status and can't be edited now");
      }
      await r.replaceFacets(id, input);
      await r.addEvent({ opportunityId: id, actorId: user.userId, type: "UPDATED" });
    });
    return managed(await ownedPost(id, user));
  },

  /** activate / pause / resume / close: one conditional UPDATE from the allowed statuses (zero rows → 409). */
  async setStatus(id: number, body: PostStatusBody, user: SessionUser): Promise<ManagedOpportunity> {
    requirePoster(user);
    const post = await ownedPost(id, user);
    const t = POST_TRANSITIONS[body.action];
    if (t.to === "OPEN" && post.apply_by < todayIst()) {
      throw new AppError("CONFLICT", "The apply-by date has passed. Edit it before opening the post.");
    }
    await transaction(async (tx) => {
      const r = createOpportunitiesRepository(within(tx));
      const closeReason = body.action === "close" ? (body.closeReason ?? null) : null;
      if (!(await r.setPostStatus(id, user.userId, t.from, t.to, closeReason))) {
        throw new AppError("CONFLICT", `A ${String(post.status).toLowerCase()} post can't be ${body.action === "close" ? "closed" : `${body.action}d`}`);
      }
      await r.addEvent({ opportunityId: id, actorId: user.userId, type: t.event, detail: closeReason });
    });
    return managed(await ownedPost(id, user));
  },

  /** The review page: the post, applicant counts and the actions allowed now. */
  async manage(id: number, user: SessionUser): Promise<ManagedOpportunity> {
    requirePoster(user);
    return managed(await ownedPost(id, user));
  },

  async mine(q: MineQuery, user: SessionUser): Promise<{ items: MyPostSummary[]; total: number }> {
    requirePoster(user);
    const { rows, total } = await repo.mine(user.userId, q);
    const ids = rows.map((r) => Number(r.id));
    const [facets, counts] = await Promise.all([repo.facets(ids, CARD_FACETS), repo.applicationCounts(ids)]);
    return {
      items: rows.map((r) => ({
        ...toSummary(r, facets),
        applicationCounts: countsFor(counts, Number(r.id)),
        updatedAt: new Date(r.updated_at).toISOString(),
      })),
      total,
    };
  },

  /** How many of the poster's posts are in each status (the My Posts tabs). */
  async mineCounts(user: SessionUser): Promise<PostCounts> {
    requirePoster(user);
    const counts = Object.fromEntries(POST_STATUSES.map((s) => [s, 0])) as PostCounts;
    for (const r of await repo.postCounts(user.userId)) {
      if (r.status in counts) counts[r.status as PostStatus] = Number(r.n);
    }
    return counts;
  },

  /** Applicants with the contact details they consented to share. Logs CONTACTS_VIEWED at most once a day. */
  async applications(id: number, q: ApplicationsQuery, user: SessionUser): Promise<{ items: ApplicationView[]; total: number }> {
    requirePoster(user);
    await ownedPost(id, user);
    const { rows, total } = await repo.listApplications(id, user.userId, q);
    if (rows.length) await repo.logContactsViewed(id, user.userId, istDayStart());
    return { items: rows.map(toApplication), total };
  },

  /** shortlist / hire / reject: one conditional UPDATE scoped to the owner's post (zero rows → 409). */
  async setApplicationStatus(id: number, appId: number, body: ApplicationStatusBody, user: SessionUser): Promise<ApplicationView> {
    requirePoster(user);
    const app = await repo.findOwnedApplication(id, appId, user.userId);
    if (!app) throw AppError.notFound("Application");
    const t = APPLICATION_TRANSITIONS[body.action];
    const rejectReason = body.action === "reject" ? (body.rejectReason ?? null) : null;
    await transaction(async (tx) => {
      const r = createOpportunitiesRepository(within(tx));
      const changed = await r.setApplicationStatus({ opportunityId: id, appId, ownerId: user.userId, from: t.from, to: t.to, rejectReason });
      if (!changed) throw new AppError("CONFLICT", `This applicant can't be moved from ${String(app.status).toLowerCase()} that way`);
      await r.addEvent({ opportunityId: id, applicationId: appId, actorId: user.userId, type: t.event, detail: rejectReason });
    });
    const updated = await repo.findOwnedApplication(id, appId, user.userId);
    if (!updated) throw AppError.notFound("Application");
    return toApplication(updated);
  },

  /** The applicant's read-only profile, addressed by application id (never by user id). */
  async applicantProfile(id: number, appId: number, user: SessionUser): Promise<ApplicantProfile> {
    requirePoster(user);
    const app = await repo.findOwnedApplication(id, appId, user.userId);
    if (!app) throw AppError.notFound("Application");
    const { user: account, skills } = await repo.applicantProfile(app.applicant_user_id);
    await repo.logContactsViewed(id, user.userId, istDayStart());
    return toApplicantProfile(app, account, skills);
  },

  // ── Applicant ────────────────────────────────────────────────────────

  /** OPEN posts whose apply-by day hasn't passed. */
  async browse(q: BrowseQuery): Promise<{ items: OpportunitySummary[]; total: number }> {
    const { rows, total } = await repo.browse(q, dayBind(todayIst()));
    const facets = await repo.facets(
      rows.map((r) => Number(r.id)),
      CARD_FACETS,
    );
    return { items: rows.map((r) => toSummary(r, facets)), total };
  },

  /** A post anyone signed in can see while it's OPEN; otherwise only its owner and people who applied to it. */
  async detail(id: number, user: SessionUser): Promise<OpportunityDetail> {
    const post = await repo.findPost(id);
    if (!post) throw AppError.notFound("Opportunity");
    const isMine = sameUser(post.owner_user_id, user.userId);
    const mine = isMine ? null : await repo.findMyApplication(id, user.userId);
    if (post.status !== "OPEN" && !isMine && !mine) throw AppError.notFound("Opportunity");
    const facets = await repo.facets([id], ALL_FACETS);
    return toDetail(post, facets, {
      isMine,
      myApplication: mine ? myApplicationOf(mine) : null,
      canApply: canApply(user.role) && !isMine && !mine && post.status === "OPEN" && post.apply_by >= todayIst(),
    });
  },

  /** Exactly what applying would share, read from the account now, with the consent text and version. */
  async applyPreview(id: number, user: SessionUser): Promise<ApplyPreview> {
    requireApplicant(user);
    await applicablePost(id, user);
    if (await repo.findMyApplication(id, user.userId)) throw new AppError("CONFLICT", "You've already applied");
    const contact = await repo.findContact(user.userId);
    if (!contact) throw AppError.notFound("Account");
    return {
      name: contact.full_name,
      email: contact.email,
      phone: contact.phone || null,
      phoneVerified: contact.is_phone_verified === "Y",
      consentText: CONSENT_TEXT,
      consentVersion: CONSENT_VERSION,
    };
  },

  /**
   * Applies with explicit consent to the current text. The contact snapshot is copied from gcode_users by the insert
   * (phone only when sharePhone), the unique constraint stops a second apply, and the APPLIED audit row is written in
   * the same transaction.
   */
  async apply(id: number, body: ApplyBody, user: SessionUser): Promise<MyApplication> {
    requireApplicant(user);
    if (body.consent !== true) throw new AppError("VALIDATION", "Tick the consent box to apply");
    if (body.consentVersion !== CONSENT_VERSION) {
      throw new AppError("CONFLICT", "The consent text has changed. Please review it again before applying.");
    }
    return transaction(async (tx) => {
      const r = createOpportunitiesRepository(within(tx));
      await applicablePost(id, user, r);
      const contact = await r.findContact(user.userId);
      if (!contact) throw AppError.badRequest("Account not found");
      if (body.sharePhone && !contact.phone) throw AppError.badRequest("Add a phone number to your profile to share it");

      const result = await r.insertApplication({
        opportunityId: id,
        userId: user.userId,
        today: dayBind(todayIst()),
        consentVersion: body.consentVersion,
        sharePhone: body.sharePhone,
        source: body.source,
      });
      if (result === "duplicate") throw new AppError("CONFLICT", "You've already applied");
      if (result === "closed") throw new AppError("CONFLICT", "This opportunity is no longer taking applications");

      await r.addEvent({ opportunityId: id, applicationId: result, actorId: user.userId, type: "APPLIED", detail: body.source });
      return { id: result, status: "APPLIED", appliedAt: new Date().toISOString() };
    });
  },
};
