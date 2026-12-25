import "server-only";
import { fieldsFor, PICK_LISTS } from "../../../lib/profile/fields";
import { stepsFor } from "../../../lib/profile/rules";
import { isOrganisation, type Category } from "../../../lib/profile/subcategories";
import { isPostgres } from "../../db/dialect";
import { transaction, type TransactionHandle } from "../../db/transaction";
import { AppError } from "../../http/errors";
import { publicSlug } from "../profile/public-slug";
import { recomputeShown } from "../profile/profile.recompute";
import { PAGE_SIZE } from "../../../lib/paging";
import { filtersFor } from "./members.filters";
import { MEMBER_TABS, type MemberCard, type MemberContact, type MemberProfile, type MemberTab } from "./members.types";

// Published profiles of every category. Signed-out visitors get masked cards (guestCard). Only fields the field table does not mark private are read
// out, and contact details only when the person asks to get in touch. Postgres only.

type Row = Record<string, unknown>;

const ROLES: Record<Category, string> = { expert: "'EXPERT'", intern: "'FRESHER'", startup: "'STARTUP', 'BUSINESS'", institute: "'INSTITUTION'", investor: "'INVESTOR'" };
const CATEGORY: Record<string, Category> = { EXPERT: "expert", FRESHER: "intern", STARTUP: "startup", BUSINESS: "startup", INSTITUTION: "institute", INVESTOR: "investor" };
const CONTACT_KEYS = new Set(["cName", "cDesig", "cEmail", "cPhone", "invContact", "invEmail", "invPhone", "invDesig"]);
/** Shown in the card's own places, or not shown at all. */
const ELSEWHERE = new Set(["fullName", "bizName", "instName", "invName", "location", "pitch", "currentTitle"]);
const PAGE = PAGE_SIZE;

interface Person {
  id: string;
  role_name: string;
  full_name: string;
  photo: string | null;
  location: string | null;
  short_bio: string | null;
  headline: string | null;
  pitch: string | null;
  display_name: string | null;
  details: Record<string, unknown>;
  verification: string | null;
  bookmarked: boolean;
  skills: string[];
}

const SELECT = `
  SELECT u.user_id AS id, r.role_name, u.full_name AS full_name, u.profile_photo_url AS photo, u.location,
         u.short_bio AS short_bio, p.headline, p.pitch, p.display_name AS display_name, p.details, x.verification, p.published_at,
         (SELECT coalesce(jsonb_agg(s.name ORDER BY s.name), '[]'::jsonb) FROM gcode_profile_skills ps JOIN gcode_skills s ON s.id = ps.skill_id
           WHERE ps.user_id = u.user_id) AS skills,
         EXISTS (SELECT 1 FROM gcode_bookmarks b WHERE b.user_id = :viewer AND b.target_id = u.user_id) AS bookmarked
    FROM gcode_profiles p
    JOIN gcode_users u ON u.user_id = p.user_id
    JOIN gcode_roles r ON r.role_id = u.role_id
    LEFT JOIN gcode_profile_private x ON x.user_id = u.user_id`;
/**
 * Published and complete. Plus profiles migrated from the old Oracle app (details.source = 'oracle'), whatever their completeness,
 * as the experts directory does (directory.repository.ts), so these tabs are not empty before people finish their profiles.
 */
const ON_SHOW = "((p.published = 'Y' AND p.completeness = 100) OR p.details->>'source' = 'oracle')";

const text = (v: unknown) => (typeof v === "string" ? v : "");
const words = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : text(v) ? [text(v)] : []);

function card(p: Person): MemberCard {
  const category = CATEGORY[p.role_name];
  const sub = text(p.details.subcategory);
  const organisation = isOrganisation(category, sub);
  return {
    id: p.id,
    category,
    name: (organisation && p.display_name) || p.display_name || p.full_name,
    imageUrl: p.photo,
    title: p.headline || sub,
    location: p.location ?? "",
    pitch: p.pitch || p.short_bio || "",
    // each category has only some of these
    chips: [...new Set([p.details.lookingFor, p.details.industry, p.details.bizCollab, p.details.invInd, p.skills].flatMap(words))],
    verified: p.verification === "VERIFIED",
    bookmarked: p.bookmarked,
  };
}

/** A signed-out visitor's card. A person is shown as initials with no photo or own words; an organisation keeps its name. */
export function guestCard(p: Person): MemberCard {
  const full = card(p);
  const sub = text(p.details.subcategory);
  const masked = { ...full, title: sub, bookmarked: false };
  if (isOrganisation(full.category as Category, sub)) return masked;
  const initials = full.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => `${w[0].toUpperCase()}.`).join(" ");
  return { ...masked, name: initials || "Member", imageUrl: null, pitch: "" };
}

/** Matches no account: what "not signed in" looks like to the queries below. */
const NOBODY = "00000000-0000-0000-0000-000000000000";

function run<T>(work: (db: TransactionHandle) => Promise<T>): Promise<T> {
  if (!isPostgres()) throw new AppError("NOT_FOUND", "Not available.");
  return transaction(work);
}

const query = async <T>(db: TransactionHandle, sql: string, binds: Record<string, string | number>) => (await db.query<T & Row>(sql, binds)).rows;

async function shown(db: TransactionHandle, viewer: string, id: string): Promise<Person> {
  await recomputeShown(db, id);
  // the owner may look at their own page before it is published
  const where = viewer === id ? "" : ` AND ${ON_SHOW}`;
  const [person] = await query<Person>(db, `${SELECT} WHERE u.user_id = :id${where}`, { viewer, id });
  if (!person || !CATEGORY[person.role_name]) throw AppError.notFound("Profile");
  return person;
}

export const membersService = {
  /** One page of a tab. `chosen` holds the filter values from the address; anything not on offer is ignored. */
  list: (signedIn: string | null, tab: MemberTab, term: string, page: number, chosen: Record<string, string> = {}) =>
    run(async (db) => {
      const guest = !signedIn;
      const viewer = signedIn ?? NOBODY;
      // no text search for a guest: it would tell them whose initials are whose
      if (guest) term = "";
      await recomputeShown(db, null);
      const category = MEMBER_TABS.find((t) => t.key === tab)!.category;
      const which = category
        ? ` AND r.role_name IN (${ROLES[category]}) AND u.user_id <> :viewer`
        : " AND EXISTS (SELECT 1 FROM gcode_bookmarks b WHERE b.user_id = :viewer AND b.target_id = u.user_id)";
      const locations = category
        ? (
            await query<{ location: string }>(
              db,
              `SELECT DISTINCT u.location FROM gcode_profiles p JOIN gcode_users u ON u.user_id = p.user_id JOIN gcode_roles r ON r.role_id = u.role_id
                WHERE ${ON_SHOW} AND r.role_name IN (${ROLES[category]}) AND u.location IS NOT NULL ORDER BY u.location LIMIT 200`,
              {},
            )
          ).map((r) => r.location)
        : [];
      const filters = filtersFor(tab, locations);
      const binds: Record<string, string | number> = { viewer, skip: page * PAGE };
      const selected: Record<string, string> = {};
      let where = which;
      filters.forEach((f, i) => {
        const value = chosen[f.key];
        if (!value || !f.options.includes(value)) return;
        selected[f.key] = value;
        if (f.match === "category") {
          // the choices are the tab labels; the role names are ours, not the caller's
          const picked = MEMBER_TABS.find((t) => t.label === value)!.category!;
          where += ` AND r.role_name IN (${ROLES[picked]})`;
          return;
        }
        binds[`f${i}`] = value;
        // keys come from the filter table above, never from the request
        where +=
          f.match === "location"
            ? ` AND u.location = :f${i}`
            : f.match === "list"
              ? ` AND jsonb_exists(p.details -> '${f.key}', :f${i})`
              : ` AND p.details ->> '${f.key}' = :f${i}`;
      });
      if (term) {
        where += ` AND lower(coalesce(p.display_name, u.full_name) || ' ' || coalesce(p.headline, '') || ' ' || coalesce(u.location, '') || ' ' || p.details::text) LIKE :pat ESCAPE '\\'`;
        binds.pat = `%${term.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;
      }
      const rows = await query<Person & { total: number }>(
        db,
        `SELECT x.*, count(*) OVER () AS total FROM (${SELECT} WHERE ${ON_SHOW}${where}) x ORDER BY x.published_at DESC NULLS LAST, x.id LIMIT ${PAGE} OFFSET :skip`,
        binds,
      );
      const items = rows.filter((p) => CATEGORY[p.role_name]);
      return { items: items.map(guest ? guestCard : card), total: Number(rows[0]?.total ?? 0), filters, selected };
    }),

  profile: (viewer: string, id: string): Promise<MemberProfile> =>
    run(async (db) => {
      const p = await shown(db, viewer, id);
      const base = card(p);
      const category = base.category as Category;
      const sub = text(p.details.subcategory);
      const lists: Record<string, string[]> = {};
      lists.domains = (await query<{ name: string }>(db, "SELECT d.name FROM gcode_expert_domains e JOIN gcode_domains d ON d.id = e.domain_id WHERE e.user_id = :id ORDER BY d.sort_order", { id })).map((r) => r.name);
      lists.skills = (await query<{ name: string }>(db, `SELECT s.name FROM gcode_profile_skills ps JOIN gcode_skills s ON s.id = ps.skill_id WHERE ps.user_id = :id ORDER BY s.name`, { id })).map((r) => r.name);
      for (const key of PICK_LISTS) if (Array.isArray(p.details[key])) lists[key] = p.details[key] as string[];

      const facts: MemberProfile["facts"] = sub ? [{ label: "Type", value: sub }] : [];
      const tags: MemberProfile["tags"] = [];
      const seen = new Set<string>();
      for (const step of stepsFor(category, sub)) {
        if (step.visibility !== "public") continue;
        for (const def of fieldsFor(category, sub, step.id)) {
          if (def.private || def.kind === "file" || seen.has(def.key) || ELSEWHERE.has(def.key) || CONTACT_KEYS.has(def.key)) continue;
          seen.add(def.key);
          if (def.kind === "chips") {
            if (lists[def.key]?.length) tags.push({ label: def.label, values: lists[def.key] });
            continue;
          }
          const value = def.key === "bio" || def.key === "about" ? (p.short_bio ?? "") : text(p.details[def.key]);
          if (value) facts.push({ label: def.label, value, ...(def.kind === "url" ? { link: true } : {}) });
        }
      }
      const career = await query<MemberProfile["career"][number]>(db, `SELECT coalesce(title, '') AS title, coalesce(organisation, '') AS org, coalesce(period_text, '') AS period, coalesce(description, '') AS "desc" FROM gcode_profile_career WHERE user_id = :id ORDER BY sort_order, id`, { id });
      const education = await query<MemberProfile["education"][number]>(db, `SELECT coalesce(institution, '') AS institution, coalesce(degree, '') AS degree, coalesce(period_text, '') AS period FROM gcode_profile_education WHERE user_id = :id ORDER BY sort_order, id`, { id });
      const projects = await query<MemberProfile["projects"][number]>(db, `SELECT coalesce(title, '') AS title, coalesce(description, '') AS "desc", coalesce(link, '') AS link FROM gcode_fresher_projects WHERE user_id = :id ORDER BY sort_order, id`, { id });
      const [has] = await query<{ n: number }>(db, "SELECT count(*) AS n FROM gcode_profile_contacts WHERE user_id = :id", { id });
      return {
        ...base,
        facts,
        tags,
        career,
        education,
        projects,
        contactable: Number(has.n) > 0 || !!p.details.invEmail || !!p.details.invPhone,
        expertSlug: category === "expert" ? await publicSlug(db, id) : null,
      };
    }),

  /** "Get in touch": the public contact details, one profile at a time. */
  contact: (viewer: string, id: string): Promise<MemberContact> =>
    run(async (db) => {
      const p = await shown(db, viewer, id);
      const contacts = await query<MemberContact["contacts"][number]>(
        db,
        `SELECT coalesce(name, '') AS name, coalesce(role_title, '') AS role, coalesce(email, '') AS email, coalesce(phone, '') AS phone
           FROM gcode_profile_contacts WHERE user_id = :id ORDER BY sort_order, id`,
        { id },
      );
      const d = p.details;
      if (!contacts.length && (d.invEmail || d.invPhone)) contacts.push({ name: text(d.invContact), role: text(d.invDesig), email: text(d.invEmail), phone: text(d.invPhone) });
      return { contacts };
    }),

  isBookmarked: (viewer: string, id: string) =>
    run(async (db) => (await query<{ n: number }>(db, "SELECT count(*) AS n FROM gcode_bookmarks WHERE user_id = :viewer AND target_id = :id", { viewer, id }))[0].n > 0),

  bookmark: (viewer: string, id: string, on: boolean) =>
    run(async (db) => {
      if (on) {
        await shown(db, viewer, id);
        await db.execute("INSERT INTO gcode_bookmarks (user_id, target_id) VALUES (:viewer, :id) ON CONFLICT DO NOTHING", { viewer, id });
      } else await db.execute("DELETE FROM gcode_bookmarks WHERE user_id = :viewer AND target_id = :id", { viewer, id });
      return { bookmarked: on };
    }),
};
