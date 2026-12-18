import { progress, type ProfileInput } from "../../../lib/profile/rules";
import type { Category } from "../../../lib/profile/subcategories";
import type { Service } from "../../../lib/profile/types";
import type { TransactionHandle } from "../../db/transaction";

// How complete a profile is, Postgres only, by the rules in lib/profile/rules. One that drops below 100% goes off show.

export type ProfileRoleKey = Category;

export async function roleOf(db: TransactionHandle, userId: string): Promise<ProfileRoleKey | null> {
  const row = await db.queryOne<{ role: ProfileRoleKey | null }>(
    `SELECT CASE r.role_name WHEN 'EXPERT' THEN 'expert' WHEN 'FRESHER' THEN 'intern'
                             WHEN 'STARTUP' THEN 'startup' WHEN 'BUSINESS' THEN 'startup' WHEN 'INSTITUTION' THEN 'institute' WHEN 'INVESTOR' THEN 'investor' END AS role
       FROM gcode_users u JOIN gcode_roles r ON r.role_id = u.role_id
      WHERE u.user_id = :userId`,
    { userId },
  );
  return row?.role ?? null;
}

export async function ensureProfile(db: TransactionHandle, userId: string): Promise<void> {
  await db.execute("INSERT INTO gcode_profiles (user_id) VALUES (:userId) ON CONFLICT DO NOTHING", { userId });
}

/** Everything the rules look at, for any number of profiles in one query (a round trip each is too slow). */
const FACTS = `
  SELECT u.user_id AS user_id, r.role_name AS role_name, u.full_name AS full_name, u.location, u.short_bio AS short_bio,
         p.headline, p.pitch, p.engagement, p.display_name AS display_name, p.completeness, p.published,
         p.details, coalesce(x.data, '{}'::jsonb) AS private_data,
         (SELECT count(*) FROM gcode_expert_domains t WHERE t.user_id = u.user_id) AS domains,
         (SELECT count(*) FROM gcode_profile_skills t WHERE t.user_id = u.user_id) AS skills,
         (SELECT coalesce(jsonb_agg(t.kind), '[]'::jsonb) FROM gcode_profile_files t WHERE t.user_id = u.user_id) AS files,
         (SELECT c.name FROM gcode_profile_contacts c WHERE c.user_id = u.user_id ORDER BY c.sort_order, c.id LIMIT 1) AS contact_name,
         (SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'typed', s.service_type_id IS NOT NULL,
                    'priced', s.rate_minor IS NOT NULL,
                    'scheduled', EXISTS (SELECT 1 FROM gcode_service_availability a WHERE a.service_id = s.id))), '[]'::jsonb)
            FROM gcode_services s WHERE s.user_id = u.user_id) AS services
    FROM gcode_users u
    JOIN gcode_roles r ON r.role_id = u.role_id
    JOIN gcode_profiles p ON p.user_id = u.user_id
    LEFT JOIN gcode_profile_private x ON x.user_id = u.user_id`;

interface Facts {
  user_id: string;
  role_name: string;
  full_name: string | null;
  location: string | null;
  short_bio: string | null;
  headline: string | null;
  pitch: string | null;
  engagement: string | null;
  display_name: string | null;
  completeness: number;
  published: string;
  details: Record<string, unknown>;
  private_data: Record<string, unknown>;
  domains: number;
  skills: number;
  files: string[];
  contact_name: string | null;
  services: { typed: boolean; priced: boolean; scheduled: boolean }[];
}

const CATEGORY: Record<string, Category> = { EXPERT: "expert", FRESHER: "intern", STARTUP: "startup", BUSINESS: "startup", INSTITUTION: "institute", INVESTOR: "investor" };

function inputOf(category: Category, f: Facts): ProfileInput {
  const fields: Record<string, string> = {};
  const lists: Record<string, unknown[]> = {};
  for (const [key, value] of Object.entries({ ...f.details, ...f.private_data })) {
    if (Array.isArray(value)) lists[key] = value;
    else if (typeof value === "string") fields[key] = value;
  }
  const columns: Record<string, string | null> = {
    fullName: f.full_name,
    location: f.location,
    currentTitle: f.headline,
    pitch: f.pitch,
    bio: f.short_bio,
    engagement: f.engagement?.toLowerCase() ?? null,
    bizName: f.display_name,
    instName: f.display_name,
    invName: f.display_name,
    cName: f.contact_name,
  };
  for (const [key, value] of Object.entries(columns)) if (value) fields[key] = value;
  // only how many there are matters to the rules
  lists.domains = Array(Number(f.domains)).fill(0);
  lists.skills = Array(Number(f.skills)).fill(0);
  const days = (on: boolean) => ({ mon: { on, s: "10:00", e: "12:00" } }) as unknown as Service["days"];
  return {
    category,
    subcategory: fields.subcategory ?? "",
    fields,
    lists,
    files: Object.fromEntries(f.files.map((kind) => [kind, true])),
    services: f.services.map((s) => ({ type: s.typed ? "set" : "", rate: s.priced ? "0" : "", days: days(s.scheduled) })),
  };
}

/** Stores the score of the rows given, and takes down any that are no longer complete. */
async function score(db: TransactionHandle, facts: Facts[]): Promise<void> {
  const changed = facts.flatMap((f) => {
    const category = CATEGORY[f.role_name];
    if (!category) return [];
    const pct = progress(inputOf(category, f)).pct;
    const stale = pct !== Number(f.completeness) || (pct < 100 && f.published === "Y");
    return stale ? [{ id: f.user_id, pct }] : [];
  });
  if (!changed.length) return;
  const rows = JSON.stringify(changed);
  await db.execute(
    `UPDATE gcode_profiles p
        SET completeness = s.pct,
            published = CASE WHEN s.pct < 100 THEN 'N' ELSE p.published END,
            published_at = CASE WHEN s.pct < 100 THEN NULL ELSE p.published_at END,
            updated_at = now() AT TIME ZONE 'utc'
       FROM json_to_recordset(CAST(:rows AS json)) AS s(id uuid, pct integer)
      WHERE p.user_id = s.id`,
    { rows },
  );
  await db.execute(
    `UPDATE gcode_users u
        SET is_profile_complete = CASE WHEN s.pct = 100 THEN 'Y' ELSE 'N' END, updated_at = now() AT TIME ZONE 'utc'
       FROM json_to_recordset(CAST(:rows AS json)) AS s(id uuid, pct integer)
      WHERE u.user_id = s.id`,
    { rows },
  );
}

export async function recompute(db: TransactionHandle, userId: string): Promise<void> {
  if (!(await roleOf(db, userId))) return;
  await ensureProfile(db, userId);
  await score(db, (await db.query<Facts & Record<string, unknown>>(`${FACTS} WHERE u.user_id = :userId`, { userId })).rows);
}

/** Every published profile (or one person's) rescored, before it is listed. */
export async function recomputeShown(db: TransactionHandle, userId: string | null): Promise<void> {
  const one = userId === null ? "" : " AND p.user_id = :userId";
  await score(db, (await db.query<Facts & Record<string, unknown>>(`${FACTS} WHERE p.published = 'Y'${one}`, userId === null ? {} : { userId })).rows);
}
