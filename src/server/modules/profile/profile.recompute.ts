import type { TransactionHandle } from "../../db/transaction";

// GCODE_PROFILE_API.RECOMPUTE, Postgres only: how complete a profile is. One that drops below 100% goes off show.

export type ProfileRoleKey = "expert" | "intern" | "startup" | "institute";

export async function roleOf(db: TransactionHandle, userId: string): Promise<ProfileRoleKey | null> {
  const row = await db.queryOne<{ role: ProfileRoleKey | null }>(
    `SELECT CASE r.role_name WHEN 'EXPERT' THEN 'expert' WHEN 'FRESHER' THEN 'intern'
                             WHEN 'STARTUP' THEN 'startup' WHEN 'BUSINESS' THEN 'startup' WHEN 'INSTITUTION' THEN 'institute' END AS role
       FROM gcode_users u JOIN gcode_roles r ON r.role_id = u.role_id
      WHERE u.user_id = :userId::numeric`,
    { userId },
  );
  return row?.role ?? null;
}

export async function ensureProfile(db: TransactionHandle, userId: string): Promise<void> {
  await db.execute("INSERT INTO gcode_profiles (user_id) VALUES (:userId::numeric) ON CONFLICT DO NOTHING", { userId });
}

const has = (table: string, extra = "") => `EXISTS (SELECT 1 FROM ${table} t WHERE t.user_id = u.user_id${extra})`;
const file = (kind: string) => has("gcode_profile_files", ` AND t.kind = '${kind}'`);

/** One condition per thing a role has to fill in. `u` is the user, `p` the profile. */
function checks(role: ProfileRoleKey): string[] {
  const basic = ["u.full_name IS NOT NULL", file("photo")];
  const career = has("gcode_profile_career", " AND t.title IS NOT NULL");
  const education = has("gcode_profile_education", " AND t.institution IS NOT NULL");
  const skills = has("gcode_profile_skills");
  if (role === "expert") {
    const community = "p.engagement IS NOT DISTINCT FROM 'COMMUNITY'";
    return [
      ...basic,
      has("gcode_expert_domains"),
      "p.headline IS NOT NULL",
      skills,
      "p.engagement IS NOT NULL",
      career,
      education,
      "u.short_bio IS NOT NULL",
      "p.pitch IS NOT NULL",
      // a community member needs no services
      `${community} OR (${has("gcode_services")} AND NOT ${has("gcode_services", " AND t.service_type_id IS NULL")})`,
      `${community} OR ${has("gcode_services", " AND t.rate_minor IS NOT NULL AND EXISTS (SELECT 1 FROM gcode_service_availability a WHERE a.service_id = t.id)")}`,
    ];
  }
  if (role === "intern") {
    return [
      ...basic,
      "p.headline IS NOT NULL",
      skills,
      "u.short_bio IS NOT NULL",
      "p.pitch IS NOT NULL",
      career,
      education,
      has("gcode_fresher_projects", " AND t.title IS NOT NULL"),
    ];
  }
  if (role === "startup") {
    const detail = (column: string) => has("gcode_startup_details", ` AND t.${column} IS NOT NULL`);
    return [
      ...basic,
      "p.pitch IS NOT NULL",
      detail("stage_id"),
      detail("funding_id"),
      detail("team_size"),
      detail("domain_id"),
      "u.location IS NOT NULL",
      detail("linkedin_url"),
      detail("public_domain"),
      file("deck"),
      has("gcode_profile_contacts", " AND t.name IS NOT NULL"),
    ];
  }
  const detail = (column: string) => has("gcode_institution_details", ` AND t.${column} IS NOT NULL`);
  // the institution's contact person is the first contact row
  const contact = (column: string) =>
    `(SELECT c.${column} FROM gcode_profile_contacts c WHERE c.user_id = u.user_id ORDER BY c.sort_order, c.id LIMIT 1) IS NOT NULL`;
  return [
    ...basic,
    "p.display_name IS NOT NULL",
    detail("website"),
    detail("institution_type_id"),
    "u.short_bio IS NOT NULL",
    file("banner"),
    file("logo"),
    contact("name"),
    contact("email"),
    contact("phone"),
  ];
}

export async function recompute(db: TransactionHandle, userId: string): Promise<void> {
  const role = await roleOf(db, userId);
  if (!role) return;
  await ensureProfile(db, userId);
  const all = checks(role);
  const row = await db.queryOne<{ filled: number }>(
    `SELECT ${all.map((c) => `CASE WHEN ${c} THEN 1 ELSE 0 END`).join(" + ")} AS filled
       FROM gcode_users u JOIN gcode_profiles p ON p.user_id = u.user_id
      WHERE u.user_id = :userId::numeric`,
    { userId },
  );
  const pct = Math.round((Number(row?.filled ?? 0) / all.length) * 100);
  await db.execute(
    `UPDATE gcode_profiles
        SET completeness = :pct,
            published = CASE WHEN :pct < 100 THEN 'N' ELSE published END,
            published_at = CASE WHEN :pct < 100 THEN NULL ELSE published_at END,
            updated_at = now() AT TIME ZONE 'utc'
      WHERE user_id = :userId::numeric`,
    { pct, userId },
  );
  await db.execute(
    "UPDATE gcode_users SET is_profile_complete = :done, updated_at = now() AT TIME ZONE 'utc' WHERE user_id = :userId::numeric",
    { done: pct === 100 ? "Y" : "N", userId },
  );
}

/** The database role names that fill in each kind of profile (the same mapping as roleOf). */
const ROLE_NAMES: Record<ProfileRoleKey, string> = {
  expert: "'EXPERT'",
  intern: "'FRESHER'",
  startup: "'STARTUP', 'BUSINESS'",
  institute: "'INSTITUTION'",
};

/**
 * RECOMPUTE for every published profile (or one person's), in one statement: a round trip per profile is far too slow
 * when the database is across the network. Rows whose score has not changed are left alone.
 */
export async function recomputeShown(db: TransactionHandle, userId: string | null): Promise<void> {
  const score = (Object.keys(ROLE_NAMES) as ProfileRoleKey[])
    .map((role) => {
      const all = checks(role);
      const filled = all.map((c) => `CASE WHEN ${c} THEN 1 ELSE 0 END`).join(" + ");
      return `WHEN r.role_name IN (${ROLE_NAMES[role]}) THEN ROUND((${filled}) * 100.0 / ${all.length})`;
    })
    .join("\n");
  const one = userId === null ? "" : " AND p.user_id = :userId::numeric";
  await db.execute(
    `WITH scored AS (
       SELECT u.user_id, CASE ${score} END AS pct
         FROM gcode_users u
         JOIN gcode_profiles p ON p.user_id = u.user_id
         JOIN gcode_roles r ON r.role_id = u.role_id
        WHERE p.published = 'Y'${one}
     ), shown AS (
       UPDATE gcode_profiles p
          SET completeness = s.pct,
              published = CASE WHEN s.pct < 100 THEN 'N' ELSE p.published END,
              published_at = CASE WHEN s.pct < 100 THEN NULL ELSE p.published_at END,
              updated_at = now() AT TIME ZONE 'utc'
         FROM scored s
        WHERE p.user_id = s.user_id AND s.pct IS NOT NULL AND (s.pct < 100 OR p.completeness IS DISTINCT FROM s.pct)
     )
     UPDATE gcode_users u
        SET is_profile_complete = CASE WHEN s.pct = 100 THEN 'Y' ELSE 'N' END,
            updated_at = now() AT TIME ZONE 'utc'
       FROM scored s
      WHERE u.user_id = s.user_id AND s.pct IS NOT NULL
        AND u.is_profile_complete IS DISTINCT FROM CASE WHEN s.pct = 100 THEN 'Y' ELSE 'N' END`,
    userId === null ? {} : { userId },
  );
}
