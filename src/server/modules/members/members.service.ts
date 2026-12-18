import "server-only";
import { fieldsFor, PICK_LISTS } from "../../../lib/profile/fields";
import { stepsFor } from "../../../lib/profile/rules";
import { isOrganisation, type Category } from "../../../lib/profile/subcategories";
import { isPostgres } from "../../db/dialect";
import { transaction, type TransactionHandle } from "../../db/transaction";
import { AppError } from "../../http/errors";
import { publicSlug } from "../profile/public-slug";
import { recomputeShown } from "../profile/profile.recompute";
import { MEMBER_TABS, type MemberCard, type MemberContact, type MemberProfile, type MemberTab } from "./members.types";

// Published profiles of every category, for signed-in people. Only fields the field table does not mark private are read
// out, and contact details only when the person asks to get in touch. Postgres only.

type Row = Record<string, unknown>;

const ROLES: Record<Category, string> = { expert: "'EXPERT'", intern: "'FRESHER'", startup: "'STARTUP', 'BUSINESS'", institute: "'INSTITUTION'", investor: "'INVESTOR'" };
const CATEGORY: Record<string, Category> = { EXPERT: "expert", FRESHER: "intern", STARTUP: "startup", BUSINESS: "startup", INSTITUTION: "institute", INVESTOR: "investor" };
const CONTACT_KEYS = new Set(["cName", "cDesig", "cEmail", "cPhone", "invContact", "invEmail", "invPhone", "invDesig"]);
/** Shown in the card's own places, or not shown at all. */
const ELSEWHERE = new Set(["fullName", "bizName", "instName", "invName", "location", "pitch", "currentTitle"]);
const PAGE = 24;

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
}

const SELECT = `
  SELECT u.user_id AS id, r.role_name, u.full_name AS full_name, u.profile_photo_url AS photo, u.location,
         u.short_bio AS short_bio, p.headline, p.pitch, p.display_name AS display_name, p.details, x.verification,
         EXISTS (SELECT 1 FROM gcode_bookmarks b WHERE b.user_id = :viewer AND b.target_id = u.user_id) AS bookmarked
    FROM gcode_profiles p
    JOIN gcode_users u ON u.user_id = p.user_id
    JOIN gcode_roles r ON r.role_id = u.role_id
    LEFT JOIN gcode_profile_private x ON x.user_id = u.user_id`;
const ON_SHOW = "p.published = 'Y' AND p.completeness = 100";

const text = (v: unknown) => (typeof v === "string" ? v : "");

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
    verified: p.verification === "VERIFIED",
    bookmarked: p.bookmarked,
  };
}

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
  list: (viewer: string, tab: MemberTab, term: string, page: number) =>
    run(async (db) => {
      await recomputeShown(db, null);
      const category = MEMBER_TABS.find((t) => t.key === tab)!.category;
      const which = category
        ? ` AND r.role_name IN (${ROLES[category]}) AND u.user_id <> :viewer`
        : " AND EXISTS (SELECT 1 FROM gcode_bookmarks b WHERE b.user_id = :viewer AND b.target_id = u.user_id)";
      const like = term ? ` AND lower(coalesce(p.display_name, u.full_name) || ' ' || coalesce(p.headline, '') || ' ' || coalesce(u.location, '') || ' ' || p.details::text) LIKE :pat ESCAPE '\\'` : "";
      const rows = await query<Person>(db, `${SELECT} WHERE ${ON_SHOW}${which}${like} ORDER BY p.published_at DESC, u.user_id LIMIT ${PAGE + 1} OFFSET :skip`, {
        viewer,
        skip: page * PAGE,
        ...(term ? { pat: `%${term.toLowerCase().replace(/[\\%_]/g, "\\$&")}%` } : {}),
      });
      return { items: rows.slice(0, PAGE).filter((p) => CATEGORY[p.role_name]).map(card), hasMore: rows.length > PAGE };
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
