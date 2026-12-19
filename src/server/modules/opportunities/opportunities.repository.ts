import "server-only";
import { DatabaseError, type BindParams } from "@/infrastructure/database";
import { standalone, type DbSource } from "@/server/db/transaction";
import { escapeLike, inList } from "@/server/modules/lookups/lookups.repository";
import type {
  ApplicationStatus,
  ApplicationsQuery,
  ApplySource,
  BrowseQuery,
  CloseReason,
  ItemKind,
  MineQuery,
  OpportunityEventType,
  OpportunityInput,
  PostStatus,
  RejectReason,
} from "./opportunities.schemas";

// All SQL for gcode_opportunities and its junctions, items, applications and events
// (DDL: docs/sql/{postgres,oracle}/02_opportunities_2026-12-18.sql; grants: docs/sql/app-user/opportunities.sql).
//
// One statement serves both databases throughout:
// - named binds; user ids bound as text (Oracle reads NUMBER, Postgres uuid) and read back as CAST(… AS VARCHAR(40));
// - OFFSET … ROWS FETCH NEXT … ROWS ONLY with COUNT(*) OVER () for pages;
// - CURRENT_TIMESTAMP for "now" (Oracle sessions run in UTC, see the db package; Postgres columns are timestamptz);
// - calendar days bound as a JS Date at UTC midnight and read back with TO_CHAR(…, 'YYYY-MM-DD');
// - new ids from `INSERT … RETURNING id INTO :id` through call(), which both drivers translate;
// - INSERT … SELECT … FROM <real table> instead of FROM dual.
// No isPostgres() branch was needed.

export interface PostRow {
  id: number;
  owner_user_id: string;
  opportunity_type: string;
  title: string;
  summary: string;
  primary_domain_id: number;
  primary_domain_name: string;
  engagement: string;
  work_mode: string;
  hours_per_week: number | null;
  duration_months: number | null;
  start_type: string;
  start_date: string | null;
  apply_by: string;
  positions: number;
  experience_level: string;
  min_education: string;
  comp_type: string;
  comp_min: number | null;
  comp_max: number | null;
  comp_period: string | null;
  currency: string;
  status: string;
  close_reason: string | null;
  poster_name: string;
  created_at: Date;
  updated_at: Date;
  opened_at: Date | null;
  [key: string]: unknown;
}

export interface FacetRow {
  opportunity_id: number;
  id: number;
  name: string;
  /** cities: the state; skills: REQUIRED/PREFERRED; otherwise null. */
  extra: string | null;
  [key: string]: unknown;
}

export interface ItemRow {
  opportunity_id: number;
  kind: string;
  item_text: string;
  [key: string]: unknown;
}

export interface ApplicationRow {
  id: number;
  opportunity_id: number;
  applicant_user_id: string;
  applicant_role: string | null;
  /** Public profile slug, only when the applicant's profile is published and complete (what /experts/[slug] shows). */
  profile_slug: string | null;
  status: string;
  reject_reason: string | null;
  source: string;
  applied_at: Date;
  status_changed_at: Date | null;
  consent_at: Date;
  consent_version: string;
  consent_share_phone: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  [key: string]: unknown;
}

export interface ContactRow {
  full_name: string;
  email: string;
  phone: string | null;
  is_phone_verified: string | null;
  [key: string]: unknown;
}

export interface Facets {
  cities: FacetRow[];
  skills: FacetRow[];
  domains: FacetRow[];
  perks: FacetRow[];
  studyFields: FacetRow[];
  languages: FacetRow[];
  items: ItemRow[];
}

export type FacetKind = Exclude<keyof Facets, "items">;

const POST_COLUMNS = `o.id, CAST(o.owner_user_id AS VARCHAR(40)) AS owner_user_id, o.opportunity_type, o.title, o.summary,
       o.primary_domain_id, d.name AS primary_domain_name, o.engagement, o.work_mode, o.hours_per_week,
       o.duration_months, o.start_type, TO_CHAR(o.start_date, 'YYYY-MM-DD') AS start_date,
       TO_CHAR(o.apply_by, 'YYYY-MM-DD') AS apply_by, o.positions, o.experience_level, o.min_education,
       o.comp_type, o.comp_min, o.comp_max, o.comp_period, o.currency, o.status, o.close_reason,
       u.full_name AS poster_name, o.created_at, o.updated_at, o.opened_at`;

const POST_FROM = `gcode_opportunities o
  JOIN gcode_domains d ON d.id = o.primary_domain_id
  JOIN gcode_users u ON u.user_id = o.owner_user_id`;

const APPLICATION_COLUMNS = `a.id, a.opportunity_id, CAST(a.applicant_user_id AS VARCHAR(40)) AS applicant_user_id,
       r.role_name AS applicant_role, p.public_slug AS profile_slug, a.status, a.reject_reason, a.source, a.applied_at, a.status_changed_at,
       a.consent_at, a.consent_version, a.consent_share_phone, a.contact_name, a.contact_email, a.contact_phone`;

const APPLICATION_FROM = `gcode_opportunity_applications a
  LEFT JOIN gcode_roles r ON r.role_id = a.applicant_role_id
  LEFT JOIN gcode_profiles p ON p.user_id = a.applicant_user_id AND p.published = 'Y' AND p.completeness = 100`;

// Junction table, lookup table, lookup column, and what goes in `extra`. Identifiers come from here only.
const FACET_SOURCES: Record<FacetKind, { junction: string; lookup: string; key: string; extra: string }> = {
  cities: { junction: "gcode_opportunity_cities", lookup: "gcode_cities", key: "city_id", extra: "l.state" },
  skills: { junction: "gcode_opportunity_skills", lookup: "gcode_skills", key: "skill_id", extra: "j.importance" },
  domains: { junction: "gcode_opportunity_domains", lookup: "gcode_domains", key: "domain_id", extra: "CAST(NULL AS VARCHAR(20))" },
  perks: { junction: "gcode_opportunity_perks", lookup: "gcode_perks", key: "perk_id", extra: "CAST(NULL AS VARCHAR(20))" },
  studyFields: { junction: "gcode_opportunity_study_fields", lookup: "gcode_study_fields", key: "study_field_id", extra: "CAST(NULL AS VARCHAR(20))" },
  languages: { junction: "gcode_opportunity_languages", lookup: "gcode_languages", key: "language_id", extra: "CAST(NULL AS VARCHAR(20))" },
};

/** A calendar day ("YYYY-MM-DD") as a bind both drivers store as that day. */
export const dayBind = (day: string) => new Date(`${day}T00:00:00Z`);

function postBinds(input: OpportunityInput): BindParams {
  return {
    oppType: input.type,
    title: input.title,
    summary: input.summary,
    primaryDomainId: input.primaryDomainId,
    engagement: input.engagement,
    workMode: input.workMode,
    hoursPerWeek: input.hoursPerWeek,
    durationMonths: input.durationMonths,
    startType: input.startType,
    startDate: input.startDate ? dayBind(input.startDate) : null,
    applyBy: dayBind(input.applyBy),
    positions: input.positions,
    experienceLevel: input.experienceLevel,
    minEducation: input.minEducation,
    compType: input.compType,
    compMin: input.compMin,
    compMax: input.compMax,
    compPeriod: input.compPeriod,
    currency: input.currency,
  };
}

function page<T extends { total_count?: unknown }>(rows: T[]): { rows: T[]; total: number } {
  return { rows, total: Number(rows[0]?.total_count ?? 0) };
}

export function createOpportunitiesRepository(source: DbSource = standalone) {
  return {
    // ── Posts ──────────────────────────────────────────────────────────

    /** A new DRAFT. The owner's role is copied from gcode_users. */
    async insertPost(ownerId: string, input: OpportunityInput): Promise<number> {
      const db = await source();
      const out = await db.call<{ id: number }>(
        `INSERT INTO gcode_opportunities (
           owner_user_id, owner_role_id, opportunity_type, title, summary, primary_domain_id, engagement, work_mode,
           hours_per_week, duration_months, start_type, start_date, apply_by, positions, experience_level,
           min_education, comp_type, comp_min, comp_max, comp_period, currency, status, created_at, updated_at)
         VALUES (
           :ownerId, (SELECT role_id FROM gcode_users WHERE user_id = :ownerId), :oppType, :title, :summary,
           :primaryDomainId, :engagement, :workMode, :hoursPerWeek, :durationMonths, :startType, :startDate, :applyBy,
           :positions, :experienceLevel, :minEducation, :compType, :compMin, :compMax, :compPeriod, :currency, 'DRAFT',
           CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         RETURNING id INTO :id`,
        { ownerId, ...postBinds(input), id: { out: "number" } },
      );
      return Number(out.id);
    },

    /** Edits the owner's post while it is in one of `editable`. False → not in such a status (or not theirs). */
    async updatePost(id: number, ownerId: string, input: OpportunityInput, editable: readonly PostStatus[]): Promise<boolean> {
      const db = await source();
      const statuses = inList("st", editable);
      const n = await db.execute(
        `UPDATE gcode_opportunities SET
           opportunity_type = :oppType, title = :title, summary = :summary, primary_domain_id = :primaryDomainId,
           engagement = :engagement, work_mode = :workMode, hours_per_week = :hoursPerWeek,
           duration_months = :durationMonths, start_type = :startType, start_date = :startDate, apply_by = :applyBy,
           positions = :positions, experience_level = :experienceLevel, min_education = :minEducation,
           comp_type = :compType, comp_min = :compMin, comp_max = :compMax, comp_period = :compPeriod,
           currency = :currency, updated_at = CURRENT_TIMESTAMP
         WHERE id = :id AND owner_user_id = :ownerId AND status IN (${statuses.sql})`,
        { id, ownerId, ...postBinds(input), ...statuses.binds },
      );
      return n > 0;
    },

    /** Replaces every junction row and item of a post (run inside the transaction that wrote the post). */
    async replaceFacets(id: number, input: OpportunityInput): Promise<void> {
      const db = await source();
      for (const { junction } of Object.values(FACET_SOURCES)) {
        await db.execute(`DELETE FROM ${junction} WHERE opportunity_id = :id`, { id });
      }
      await db.execute("DELETE FROM gcode_opportunity_items WHERE opportunity_id = :id", { id });

      for (const s of input.skills) {
        await db.execute(
          "INSERT INTO gcode_opportunity_skills (opportunity_id, skill_id, importance) VALUES (:id, :skillId, :importance)",
          { id, skillId: s.skillId, importance: s.importance },
        );
      }
      const plain: [FacetKind, number[]][] = [
        ["cities", input.cityIds],
        ["domains", input.domainIds],
        ["perks", input.perkIds],
        ["studyFields", input.studyFieldIds],
        ["languages", input.languageIds],
      ];
      for (const [kind, ids] of plain) {
        const { junction, key } = FACET_SOURCES[kind];
        for (const ref of ids) {
          await db.execute(`INSERT INTO ${junction} (opportunity_id, ${key}) VALUES (:id, :refId)`, { id, refId: ref });
        }
      }
      const items: [ItemKind, string[]][] = [
        ["RESPONSIBILITY", input.responsibilities],
        ["REQUIREMENT", input.requirements],
        ["NICE_TO_HAVE", input.niceToHave],
      ];
      for (const [kind, texts] of items) {
        for (const [i, text] of texts.entries()) {
          await db.execute(
            "INSERT INTO gcode_opportunity_items (opportunity_id, kind, sort_order, item_text) VALUES (:id, :itemKind, :sortOrder, :itemText)",
            { id, itemKind: kind, sortOrder: i + 1, itemText: text },
          );
        }
      }
    },

    async findPost(id: number): Promise<PostRow | null> {
      const db = await source();
      return db.queryOne<PostRow>(`SELECT ${POST_COLUMNS} FROM ${POST_FROM} WHERE o.id = :id`, { id });
    },

    /** The owner's post, or null for someone else's or a missing one (both → 404). */
    async findOwnedPost(id: number, ownerId: string): Promise<PostRow | null> {
      const db = await source();
      return db.queryOne<PostRow>(`SELECT ${POST_COLUMNS} FROM ${POST_FROM} WHERE o.id = :id AND o.owner_user_id = :ownerId`, {
        id,
        ownerId,
      });
    },

    /** Names for the junction rows and the items of the given posts, for cards and detail. */
    async facets(ids: readonly number[], kinds: readonly (FacetKind | "items")[]): Promise<Facets> {
      const out: Facets = { cities: [], skills: [], domains: [], perks: [], studyFields: [], languages: [], items: [] };
      if (ids.length === 0) return out;
      const list = inList("o", ids);
      const db = await source();
      for (const kind of kinds) {
        if (kind === "items") {
          const { rows } = await db.query<ItemRow>(
            `SELECT opportunity_id, kind, item_text FROM gcode_opportunity_items
              WHERE opportunity_id IN (${list.sql}) ORDER BY opportunity_id, kind, sort_order`,
            list.binds,
          );
          out.items = rows;
          continue;
        }
        const f = FACET_SOURCES[kind];
        const { rows } = await db.query<FacetRow>(
          `SELECT j.opportunity_id, l.id, l.name, ${f.extra} AS extra
             FROM ${f.junction} j JOIN ${f.lookup} l ON l.id = j.${f.key}
            WHERE j.opportunity_id IN (${list.sql})
            ORDER BY j.opportunity_id, ${kind === "skills" ? "j.importance DESC, " : ""}l.name`,
          list.binds,
        );
        out[kind] = rows;
      }
      return out;
    },

    /** OPEN posts whose apply-by day is today or later, newest first. Filters are exact (enum or lookup id). */
    async browse(q: BrowseQuery, today: Date): Promise<{ rows: PostRow[]; total: number }> {
      const where = ["o.status = 'OPEN'", "o.apply_by >= :today"];
      const binds: BindParams = { today, limit: q.limit, offset: q.offset };
      const eq: [keyof BrowseQuery, string][] = [
        ["type", "o.opportunity_type"],
        ["workMode", "o.work_mode"],
        ["engagement", "o.engagement"],
        ["experienceLevel", "o.experience_level"],
        ["compType", "o.comp_type"],
      ];
      for (const [key, column] of eq) {
        if (q[key] !== undefined) {
          where.push(`${column} = :f_${key}`);
          binds[`f_${key}`] = q[key] as string;
        }
      }
      if (q.domainId) {
        where.push(
          "(o.primary_domain_id = :domainId OR EXISTS (SELECT 1 FROM gcode_opportunity_domains x WHERE x.opportunity_id = o.id AND x.domain_id = :domainId))",
        );
        binds.domainId = q.domainId;
      }
      const exists: [keyof BrowseQuery, FacetKind][] = [
        ["skillId", "skills"],
        ["cityId", "cities"],
        ["studyFieldId", "studyFields"],
        ["languageId", "languages"],
      ];
      for (const [key, kind] of exists) {
        if (q[key] !== undefined) {
          const f = FACET_SOURCES[kind];
          where.push(`EXISTS (SELECT 1 FROM ${f.junction} x WHERE x.opportunity_id = o.id AND x.${f.key} = :f_${key})`);
          binds[`f_${key}`] = q[key] as number;
        }
      }
      if (q.q) {
        where.push("UPPER(o.title) LIKE '%' || UPPER(:q) || '%' ESCAPE '\\'");
        binds.q = escapeLike(q.q);
      }
      const db = await source();
      const { rows } = await db.query<PostRow & { total_count: number }>(
        `SELECT ${POST_COLUMNS}, COUNT(*) OVER () AS total_count
           FROM ${POST_FROM}
          WHERE ${where.join(" AND ")}
          ORDER BY o.opened_at DESC, o.id DESC
          OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
        binds,
      );
      return page(rows);
    },

    /** The owner's posts, most recently changed first. */
    async mine(ownerId: string, q: MineQuery): Promise<{ rows: PostRow[]; total: number }> {
      const binds: BindParams = { ownerId, limit: q.limit, offset: q.offset };
      let status = "";
      if (q.status) {
        status = " AND o.status = :status";
        binds.status = q.status;
      }
      const db = await source();
      const { rows } = await db.query<PostRow & { total_count: number }>(
        `SELECT ${POST_COLUMNS}, COUNT(*) OVER () AS total_count
           FROM ${POST_FROM}
          WHERE o.owner_user_id = :ownerId${status}
          ORDER BY o.updated_at DESC, o.id DESC
          OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
        binds,
      );
      return page(rows);
    },

    async postCounts(ownerId: string): Promise<{ status: string; n: number }[]> {
      const db = await source();
      const { rows } = await db.query<{ status: string; n: number }>(
        "SELECT status, COUNT(*) AS n FROM gcode_opportunities WHERE owner_user_id = :ownerId GROUP BY status",
        { ownerId },
      );
      return rows;
    },

    async applicationCounts(ids: readonly number[]): Promise<{ opportunity_id: number; status: string; n: number }[]> {
      if (ids.length === 0) return [];
      const list = inList("o", ids);
      const db = await source();
      const { rows } = await db.query<{ opportunity_id: number; status: string; n: number }>(
        `SELECT opportunity_id, status, COUNT(*) AS n FROM gcode_opportunity_applications
          WHERE opportunity_id IN (${list.sql}) AND withdrawn_at IS NULL
          GROUP BY opportunity_id, status`,
        list.binds,
      );
      return rows;
    },

    /**
     * One conditional UPDATE: the owner's post moves to `to` only from a status in `from`. False → zero rows (wrong
     * state). `opened_at` is set on the first activation; `closed_at` and the reason on close.
     */
    async setPostStatus(
      id: number,
      ownerId: string,
      from: readonly PostStatus[],
      to: PostStatus,
      closeReason: CloseReason | null,
    ): Promise<boolean> {
      const statuses = inList("st", from);
      const db = await source();
      const n = await db.execute(
        // Every :toStatus is CAST to one type: Postgres refuses a parameter it would read as varchar in one place
        // and text in another ("inconsistent types deduced for parameter").
        `UPDATE gcode_opportunities SET
           status = CAST(:toStatus AS VARCHAR(10)),
           opened_at = CASE WHEN CAST(:toStatus AS VARCHAR(10)) = 'OPEN' THEN COALESCE(opened_at, CURRENT_TIMESTAMP) ELSE opened_at END,
           closed_at = CASE WHEN CAST(:toStatus AS VARCHAR(10)) = 'CLOSED' THEN CURRENT_TIMESTAMP ELSE closed_at END,
           close_reason = CASE WHEN CAST(:toStatus AS VARCHAR(10)) = 'CLOSED' THEN :closeReason ELSE close_reason END,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = :id AND owner_user_id = :ownerId AND status IN (${statuses.sql})`,
        { id, ownerId, toStatus: to, closeReason, ...statuses.binds },
      );
      return n > 0;
    },

    // ── Applications ───────────────────────────────────────────────────

    /** The caller's own application to a post, if any. */
    async findMyApplication(opportunityId: number, userId: string): Promise<ApplicationRow | null> {
      const db = await source();
      return db.queryOne<ApplicationRow>(
        `SELECT ${APPLICATION_COLUMNS} FROM ${APPLICATION_FROM}
          WHERE a.opportunity_id = :opportunityId AND a.applicant_user_id = :userId`,
        { opportunityId, userId },
      );
    },

    /** What would be shared: read from gcode_users, never from the request. */
    async findContact(userId: string): Promise<ContactRow | null> {
      const db = await source();
      return db.queryOne<ContactRow>(
        "SELECT full_name, email, phone, is_phone_verified FROM gcode_users WHERE user_id = :userId",
        { userId },
      );
    },

    /**
     * Inserts the application with the contact snapshot copied from gcode_users in the same statement, and only while
     * the post is OPEN, its apply-by day not past, and not the applicant's own. The unique (opportunity, applicant)
     * constraint stops a second apply. Returns the new id, "duplicate", or "closed" (zero rows).
     */
    async insertApplication(p: {
      opportunityId: number;
      userId: string;
      today: Date;
      consentVersion: string;
      sharePhone: boolean;
      source: ApplySource;
    }): Promise<number | "duplicate" | "closed"> {
      const db = await source();
      let n: number;
      try {
        n = await db.execute(
          `INSERT INTO gcode_opportunity_applications (
             opportunity_id, applicant_user_id, applicant_role_id, status, source, applied_at,
             consent_at, consent_version, consent_share_phone, contact_name, contact_email, contact_phone)
           SELECT o.id, u.user_id, u.role_id, 'APPLIED', :applySource, CURRENT_TIMESTAMP,
                  CURRENT_TIMESTAMP, :consentVersion, CAST(:sharePhone AS CHAR(1)), u.full_name, u.email,
                  CASE WHEN CAST(:sharePhone AS CHAR(1)) = 'Y' THEN u.phone ELSE NULL END
             FROM gcode_opportunities o JOIN gcode_users u ON u.user_id = :userId
            WHERE o.id = :opportunityId AND o.status = 'OPEN' AND o.apply_by >= :today
              AND o.owner_user_id <> u.user_id`,
          {
            opportunityId: p.opportunityId,
            userId: p.userId,
            today: p.today,
            consentVersion: p.consentVersion,
            sharePhone: p.sharePhone ? "Y" : "N",
            applySource: p.source,
          },
        );
      } catch (err) {
        if (DatabaseError.is(err) && err.code === "UNIQUE_VIOLATION") return "duplicate";
        throw err;
      }
      if (n === 0) return "closed";
      const row = await db.queryOne<{ id: number }>(
        "SELECT id FROM gcode_opportunity_applications WHERE opportunity_id = :opportunityId AND applicant_user_id = :userId",
        { opportunityId: p.opportunityId, userId: p.userId },
      );
      return Number(row?.id);
    },

    async findApplication(id: number): Promise<ApplicationRow | null> {
      const db = await source();
      return db.queryOne<ApplicationRow>(`SELECT ${APPLICATION_COLUMNS} FROM ${APPLICATION_FROM} WHERE a.id = :id`, { id });
    },

    /** Applicants of the owner's post, oldest first. */
    async listApplications(
      opportunityId: number,
      ownerId: string,
      q: ApplicationsQuery,
    ): Promise<{ rows: ApplicationRow[]; total: number }> {
      const binds: BindParams = { opportunityId, ownerId, limit: q.limit, offset: q.offset };
      let status = "";
      if (q.status) {
        status = " AND a.status = :status";
        binds.status = q.status;
      }
      const db = await source();
      const { rows } = await db.query<ApplicationRow & { total_count: number }>(
        `SELECT ${APPLICATION_COLUMNS}, COUNT(*) OVER () AS total_count
           FROM ${APPLICATION_FROM}
           JOIN gcode_opportunities o ON o.id = a.opportunity_id
          WHERE a.opportunity_id = :opportunityId AND o.owner_user_id = :ownerId AND a.withdrawn_at IS NULL${status}
          ORDER BY a.applied_at, a.id
          OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
        binds,
      );
      return page(rows);
    },

    /** An applicant of the owner's post, or null (someone else's post, another post's applicant, or missing → 404). */
    async findOwnedApplication(opportunityId: number, appId: number, ownerId: string): Promise<ApplicationRow | null> {
      const db = await source();
      return db.queryOne<ApplicationRow>(
        `SELECT ${APPLICATION_COLUMNS}
           FROM ${APPLICATION_FROM}
           JOIN gcode_opportunities o ON o.id = a.opportunity_id
          WHERE a.id = :appId AND a.opportunity_id = :opportunityId AND o.owner_user_id = :ownerId`,
        { appId, opportunityId, ownerId },
      );
    },

    /** One conditional UPDATE, scoped to the owner's post. False → zero rows (wrong state). */
    async setApplicationStatus(p: {
      opportunityId: number;
      appId: number;
      ownerId: string;
      from: readonly ApplicationStatus[];
      to: ApplicationStatus;
      rejectReason: RejectReason | null;
    }): Promise<boolean> {
      const statuses = inList("st", p.from);
      const db = await source();
      const n = await db.execute(
        `UPDATE gcode_opportunity_applications SET
           status = :toStatus, reject_reason = :rejectReason, status_changed_at = CURRENT_TIMESTAMP, status_changed_by = :ownerId
         WHERE id = :appId AND opportunity_id = :opportunityId AND status IN (${statuses.sql})
           AND EXISTS (SELECT 1 FROM gcode_opportunities o WHERE o.id = :opportunityId AND o.owner_user_id = :ownerId)`,
        { appId: p.appId, opportunityId: p.opportunityId, ownerId: p.ownerId, toStatus: p.to, rejectReason: p.rejectReason, ...statuses.binds },
      );
      return n > 0;
    },

    /** The applicant's account fields and approved profile skills, for the poster's read-only view. */
    async applicantProfile(userId: string): Promise<{
      user: { full_name: string; role_name: string | null; location: string | null; short_bio: string | null } | null;
      skills: string[];
    }> {
      const db = await source();
      const user = await db.queryOne<{ full_name: string; role_name: string | null; location: string | null; short_bio: string | null }>(
        `SELECT u.full_name, r.role_name, u.location, u.short_bio
           FROM gcode_users u LEFT JOIN gcode_roles r ON r.role_id = u.role_id
          WHERE u.user_id = :userId`,
        { userId },
      );
      const { rows } = await db.query<{ name: string }>(
        `SELECT s.name FROM gcode_profile_skills ps JOIN gcode_skills s ON s.id = ps.skill_id
          WHERE ps.user_id = :userId AND s.status = 'APPROVED' ORDER BY s.name`,
        { userId },
      );
      return { user, skills: rows.map((r) => r.name) };
    },

    // ── Audit ──────────────────────────────────────────────────────────

    /** Appends to the audit log (also the future notification outbox). Run in the same transaction as the change. */
    async addEvent(e: {
      opportunityId: number;
      applicationId?: number | null;
      actorId: string;
      type: OpportunityEventType;
      detail?: string | null;
    }): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_opportunity_events (opportunity_id, application_id, actor_user_id, event_type, detail, created_at)
         VALUES (:opportunityId, :applicationId, :actorId, :eventType, :detail, CURRENT_TIMESTAMP)`,
        {
          opportunityId: e.opportunityId,
          applicationId: e.applicationId ?? null,
          actorId: e.actorId,
          eventType: e.type,
          detail: e.detail ?? null,
        },
      );
    },

    /** CONTACTS_VIEWED, at most once per owner per post since `since` (the start of the day). */
    async logContactsViewed(opportunityId: number, ownerId: string, since: Date): Promise<void> {
      const db = await source();
      await db.execute(
        `INSERT INTO gcode_opportunity_events (opportunity_id, application_id, actor_user_id, event_type, detail, created_at)
         SELECT o.id, NULL, o.owner_user_id, 'CONTACTS_VIEWED', NULL, CURRENT_TIMESTAMP
           FROM gcode_opportunities o
          WHERE o.id = :opportunityId AND o.owner_user_id = :ownerId
            AND NOT EXISTS (SELECT 1 FROM gcode_opportunity_events e
                             WHERE e.opportunity_id = o.id AND e.actor_user_id = o.owner_user_id
                               AND e.event_type = 'CONTACTS_VIEWED' AND e.created_at >= :since)`,
        { opportunityId, ownerId, since },
      );
    },
  };
}

export type OpportunitiesRepository = ReturnType<typeof createOpportunitiesRepository>;
export const opportunitiesRepository = createOpportunitiesRepository();
