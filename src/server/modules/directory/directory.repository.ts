import { isPostgres } from "../../db/dialect";
import { standalone, transaction, type DbSource } from "../../db/transaction";
import { recompute } from "../profile/profile.recompute";
import { idList } from "../slots/slots.repository";
import type { DirectoryParams } from "./directory.schemas";

// Grants: docs/sql/app-user/directory.sql. Still in PL/SQL until the profile domain is ported:
// on Oracle GCODE_PROFILE_API.RECOMPUTE (the completeness re-check) and GCODE_PUBLIC_SLUG (writes a slug the first time).

/** Someone on show: published, complete, and still an expert. */
const LISTED = `FROM gcode_profiles p
  JOIN gcode_users u ON u.user_id = p.user_id
  JOIN gcode_roles ro ON ro.role_id = u.role_id AND ro.role_name = 'EXPERT'`;
const ON_SHOW = `p.published = 'Y' AND p.completeness = 100`;
/** A service with a price the expert can actually take. */
const PAYABLE = `sv.rate_minor IS NOT NULL AND (sv.rate_minor = 0 OR gcode_can_take_paid(sv.user_id) = 1)`;

const BOOKABLE = `CASE WHEN p.engagement = 'PROVIDER' AND EXISTS (
    SELECT 1 FROM gcode_services sv WHERE sv.user_id = u.user_id AND ${PAYABLE}
       AND EXISTS (SELECT 1 FROM gcode_service_availability a WHERE a.service_id = sv.id)) THEN 1 ELSE 0 END`;

const PERSON = `CAST(u.user_id AS VARCHAR(40)) AS user_id, u.full_name, u.profile_photo_url, u.location, u.short_bio, p.headline, p.engagement, p.public_slug`;

export interface PersonRow {
  user_id: string;
  full_name: string;
  profile_photo_url: string | null;
  location: string | null;
  short_bio: string | null;
  headline: string | null;
  engagement: "PROVIDER" | "COMMUNITY" | null;
  public_slug: string | null;
}

export interface CareerRow {
  id: number;
  title: string;
  organisation: string | null;
  period_text: string | null;
  description: string | null;
}

export interface EducationRow {
  institution: string;
  degree: string | null;
  period_text: string | null;
}

export interface ReviewRow {
  stars: number;
  comment_text: string | null;
  full_name: string;
  created_at: string;
}

export function createDirectoryRepository(source: DbSource = standalone) {
  async function rows<T>(sql: string, binds: Record<string, string | number | null> = {}): Promise<T[]> {
    const db = await source();
    const res = await db.query<T & Record<string, unknown>>(sql, binds);
    return res.rows;
  }

  /** One row per expert and value, for a page of experts. */
  function perUser<T>(userIds: string[], sql: (ids: string) => string): Promise<T[]> {
    if (!userIds.length) return Promise.resolve([]);
    const list = idList(userIds);
    return rows<T>(sql(list.sql), list.binds);
  }

  return {
    /** The public side never trusts the stored flags: published experts are re-scored, and unpublished below 100%. */
    async gate(userId: string | null): Promise<void> {
      const db = await source();
      if (isPostgres()) {
        const one = userId === null ? "" : " AND user_id = :userId::numeric";
        const { rows: live } = await db.query<{ user_id: string }>(
          `SELECT CAST(user_id AS VARCHAR(40)) AS user_id FROM gcode_profiles WHERE published = 'Y'${one} LIMIT 500`,
          userId === null ? {} : { userId },
        );
        await transaction(async (tx) => {
          for (const p of live) await recompute(tx, p.user_id);
        });
        return;
      }
      await db.execute(
        `BEGIN
           FOR r IN (SELECT user_id FROM gcode_profiles
                      WHERE published = 'Y' AND (:userId IS NULL OR user_id = TO_NUMBER(:userId))
                      FETCH FIRST 500 ROWS ONLY) LOOP
             gcode_profile_api.recompute(r.user_id);
           END LOOP;
           COMMIT;
         END;`,
        { userId },
      );
    },

    async paymentsEnabled(): Promise<boolean> {
      const [row] = await rows<{ on_flag: number }>(`SELECT gcode_payments_enabled() AS on_flag FROM dual`);
      return row?.on_flag === 1;
    },

    /** One page of the directory (one row more than asked, to know whether there is another), with the totals. */
    search(f: DirectoryParams) {
      const like = f.term === null ? null : `%${f.term.replace(/[\\%_]/g, "\\$&")}%`;
      return rows<PersonRow & { tot: number; nbook: number }>(
        `SELECT x.*, COUNT(*) OVER () AS tot, COALESCE(SUM(x.bk) OVER (), 0) AS nbook
           FROM (
             SELECT ${PERSON}, u.user_id AS id_num, ${BOOKABLE} AS bk,
                    (SELECT MAX(rt.rating_avg) FROM v_gcode_user_rating rt WHERE rt.user_id = u.user_id) AS rate_avg,
                    (SELECT MIN(sv.rate_minor) FROM gcode_services sv WHERE sv.user_id = u.user_id AND sv.rate_minor IS NOT NULL) AS price_from
               ${LISTED}
              WHERE ${ON_SHOW}
                AND (CAST(:pat AS VARCHAR(4000)) IS NULL
                  OR LOWER(u.full_name) LIKE :pat ESCAPE '\\'
                  OR LOWER(COALESCE(p.headline, ' ')) LIKE :pat ESCAPE '\\'
                  OR EXISTS (SELECT 1 FROM gcode_profile_skills ps JOIN gcode_skills sk ON sk.id = ps.skill_id
                              WHERE ps.user_id = u.user_id AND sk.name_key LIKE :pat ESCAPE '\\')
                  OR EXISTS (SELECT 1 FROM gcode_expert_domains ed JOIN gcode_domains d ON d.id = ed.domain_id
                              WHERE ed.user_id = u.user_id AND LOWER(d.name) LIKE :pat ESCAPE '\\'))
                AND (CAST(:dom AS VARCHAR(400)) IS NULL OR EXISTS (SELECT 1 FROM gcode_expert_domains ed JOIN gcode_domains d ON d.id = ed.domain_id
                                              WHERE ed.user_id = u.user_id AND LOWER(d.name) = :dom))
                AND (CAST(:loc AS VARCHAR(400)) IS NULL OR LOWER(u.location) = :loc)
                AND ((CAST(:svc AS VARCHAR(400)) IS NULL AND CAST(:pmin AS NUMERIC) IS NULL AND CAST(:pmax AS NUMERIC) IS NULL)
                  OR EXISTS (SELECT 1 FROM gcode_services sv LEFT JOIN gcode_service_types st ON st.id = sv.service_type_id
                              WHERE sv.user_id = u.user_id AND ${PAYABLE}
                                AND (CAST(:svc AS VARCHAR(400)) IS NULL OR LOWER(st.name) = :svc)
                                AND (CAST(:pmin AS NUMERIC) IS NULL OR sv.rate_minor >= :pmin)
                                AND (CAST(:pmax AS NUMERIC) IS NULL OR sv.rate_minor <= :pmax)))
           ) x
          WHERE :only_bookable = 0 OR x.bk = 1
          ORDER BY CASE WHEN :sort_by = 'rating' THEN COALESCE(x.rate_avg, 0) END DESC NULLS LAST,
                   x.bk DESC,
                   CASE WHEN :sort_by = 'price' THEN x.price_from END ASC NULLS LAST,
                   x.rate_avg DESC NULLS LAST, x.full_name, x.id_num
         OFFSET :skip_rows ROWS FETCH NEXT :take_rows ROWS ONLY`,
        {
          pat: like, dom: f.domain, loc: f.location, svc: f.service, pmin: f.priceMinMinor, pmax: f.priceMaxMinor,
          only_bookable: f.bookableOnly ? 1 : 0, sort_by: f.sort, skip_rows: f.offset, take_rows: f.limit + 1,
        },
      );
    },

    async person(userId: string): Promise<PersonRow | null> {
      const [row] = await rows<PersonRow>(`SELECT ${PERSON} ${LISTED} WHERE p.user_id = TO_NUMBER(:userId) AND ${ON_SHOW}`, { userId });
      return row ?? null;
    },

    /** Whose slug this is, published or not. */
    async ownerOfSlug(slug: string): Promise<string | null> {
      const [row] = await rows<{ user_id: string }>(`SELECT CAST(user_id AS VARCHAR(40)) AS user_id FROM gcode_profiles WHERE public_slug = :slug`, {
        slug: slug.toLowerCase(),
      });
      return row?.user_id ?? null;
    },

    async pitch(userId: string): Promise<string | null> {
      const [row] = await rows<{ pitch: string | null }>(`SELECT pitch FROM gcode_profiles WHERE user_id = TO_NUMBER(:userId)`, { userId });
      return row?.pitch ?? null;
    },

    async slugFor(userId: string): Promise<string | null> {
      const db = await source();
      if (isPostgres()) {
        const [row] = await rows<{ slug: string | null }>(`SELECT gcode_public_slug(TO_NUMBER(:userId)) AS slug`, { userId });
        return row?.slug ?? null;
      }
      const out = await db.call<{ slug: string | null }>(`BEGIN :slug := gcode_public_slug(TO_NUMBER(:userId)); COMMIT; END;`, {
        userId,
        slug: { out: "string" },
      });
      return out.slug;
    },

    /** Everyone on show, for matching a guest preview reference. */
    listed() {
      return rows<{ user_id: string; public_slug: string | null }>(`SELECT CAST(p.user_id AS VARCHAR(40)) AS user_id, p.public_slug ${LISTED} WHERE ${ON_SHOW}`);
    },

    ratings(userIds: string[]) {
      return perUser<{ user_id: string; rating_count: number; rating_avg: number }>(
        userIds,
        (ids) => `SELECT CAST(user_id AS VARCHAR(40)) AS user_id, rating_count, rating_avg FROM v_gcode_user_rating WHERE user_id IN (${ids})`,
      );
    },

    skills(userIds: string[]) {
      return perUser<{ user_id: string; name: string }>(
        userIds,
        (ids) => `SELECT CAST(ps.user_id AS VARCHAR(40)) AS user_id, sk.name FROM gcode_profile_skills ps
                    JOIN gcode_skills sk ON sk.id = ps.skill_id WHERE ps.user_id IN (${ids}) ORDER BY ps.user_id, sk.name`,
      );
    },

    domains(userIds: string[]) {
      return perUser<{ user_id: string; name: string }>(
        userIds,
        (ids) => `SELECT CAST(ed.user_id AS VARCHAR(40)) AS user_id, d.name FROM gcode_expert_domains ed
                    JOIN gcode_domains d ON d.id = ed.domain_id WHERE ed.user_id IN (${ids}) ORDER BY ed.user_id, d.sort_order`,
      );
    },

    /** Experts with a paid session and opening hours: "paid soon" while payments are not available to them. */
    async withPaidService(userIds: string[]): Promise<Set<string>> {
      const found = await perUser<{ user_id: string }>(
        userIds,
        (ids) => `SELECT DISTINCT CAST(s.user_id AS VARCHAR(40)) AS user_id FROM gcode_services s WHERE s.user_id IN (${ids})
                    AND s.rate_minor > 0 AND EXISTS (SELECT 1 FROM gcode_service_availability a WHERE a.service_id = s.id)`,
      );
      return new Set(found.map((r) => r.user_id));
    },

    async filterCounts() {
      const domains = await rows<{ value: string; count: number }>(
        `SELECT d.name AS "value", COUNT(DISTINCT ed.user_id) AS "count"
           FROM gcode_expert_domains ed
           JOIN gcode_domains d ON d.id = ed.domain_id
           JOIN gcode_profiles p ON p.user_id = ed.user_id AND ${ON_SHOW}
           JOIN gcode_users u ON u.user_id = ed.user_id
           JOIN gcode_roles ro ON ro.role_id = u.role_id AND ro.role_name = 'EXPERT'
          GROUP BY d.name ORDER BY d.name FETCH FIRST 200 ROWS ONLY`,
      );
      const locations = await rows<{ value: string; count: number }>(
        `SELECT u.location AS "value", COUNT(*) AS "count" ${LISTED}
          WHERE ${ON_SHOW} AND u.location IS NOT NULL
          GROUP BY u.location ORDER BY u.location FETCH FIRST 200 ROWS ONLY`,
      );
      const services = await rows<{ value: string; count: number }>(
        `SELECT st.name AS "value", COUNT(DISTINCT sv.user_id) AS "count"
           FROM gcode_services sv
           JOIN gcode_service_types st ON st.id = sv.service_type_id
           JOIN gcode_profiles p ON p.user_id = sv.user_id AND ${ON_SHOW}
           JOIN gcode_users u ON u.user_id = sv.user_id
           JOIN gcode_roles ro ON ro.role_id = u.role_id AND ro.role_name = 'EXPERT'
          WHERE ${PAYABLE}
          GROUP BY st.name ORDER BY st.name FETCH FIRST 100 ROWS ONLY`,
      );
      const [max] = await rows<{ max_price: number }>(
        `SELECT COALESCE(MAX(sv.rate_minor), 0) AS max_price
           FROM gcode_services sv JOIN gcode_profiles p ON p.user_id = sv.user_id AND ${ON_SHOW}
          WHERE ${PAYABLE}`,
      );
      return { domains, locations, services, maxPriceMinor: max?.max_price ?? 0 };
    },

    /** Roles with a title, in display order. */
    career(userId: string) {
      return rows<CareerRow>(
        `SELECT id, title, organisation, period_text, description FROM gcode_profile_career
          WHERE user_id = TO_NUMBER(:userId) AND title IS NOT NULL ORDER BY sort_order, id`,
        { userId },
      );
    },

    education(userId: string) {
      return rows<EducationRow>(
        `SELECT institution, degree, period_text FROM gcode_profile_education
          WHERE user_id = TO_NUMBER(:userId) AND institution IS NOT NULL ORDER BY sort_order, id`,
        { userId },
      );
    },

    /** The latest ratings the expert received on their own sessions. */
    reviews(userId: string) {
      return rows<ReviewRow>(
        `SELECT g.stars, g.comment_text, u.full_name, TO_CHAR(SYS_EXTRACT_UTC(g.created_at), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at
           FROM gcode_ratings g
           JOIN gcode_bookings bk ON bk.id = g.booking_id AND bk.expert_id = g.ratee_id
           JOIN gcode_users u ON u.user_id = g.rater_id
          WHERE g.ratee_id = TO_NUMBER(:userId)
          ORDER BY g.created_at DESC, g.id DESC FETCH FIRST 10 ROWS ONLY`,
        { userId },
      );
    },
  };
}

export type DirectoryRepository = ReturnType<typeof createDirectoryRepository>;
