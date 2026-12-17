import { randomBytes } from "node:crypto";
import { BASE_PATH } from "../../../lib/base-path";
import { transaction, type TransactionHandle } from "../../db/transaction";
import { ServiceError } from "../../http/service-error";
import { bad, day, has, isObject, item, list, minutes, str, type Body } from "./profile.input";
import { ensureProfile, recompute, roleOf, type ProfileRoleKey } from "./profile.recompute";

// GCODE_PROFILE_API in TypeScript, Postgres only (Oracle keeps the package). Every call is one transaction,
// as every PL/SQL block was: a refusal leaves nothing half-saved.

const SECTIONS: Record<ProfileRoleKey, string[]> = {
  expert: ["basic", "expertise", "journey", "about", "services"],
  intern: ["basic", "profile", "journey", "projects"],
  startup: ["basic", "pitch", "company", "team"],
  institute: ["basic", "info", "contact"],
};
const WEEK = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DURATIONS: Record<string, number> = { "15 min": 15, "30 min": 30, "45 min": 45, "1 hr": 60 };
const BUFFERS: Record<string, number> = { "No buffer": 0, "5 min": 5, "10 min": 10, "15 min": 15, "30 min": 30 };
const UTC_NOW = "now() AT TIME ZONE 'utc'";
const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_DECK = 10 * 1024 * 1024;

type Row = Record<string, unknown>;
type Db = TransactionHandle;

async function rows<T>(db: Db, sql: string, binds: Record<string, string | number | null>): Promise<T[]> {
  return (await db.query<T & Row>(sql, binds)).rows;
}

async function needRole(db: Db, userId: string): Promise<ProfileRoleKey> {
  const role = await roleOf(db, userId);
  if (!role) throw new ServiceError(403, "Choose who you are first");
  return role;
}

const fileUrl = (key: string) => `${BASE_PATH}/api/files/${key}`;

/** Oracle's put-if-not-null. */
function put(target: Record<string, unknown>, key: string, value: unknown) {
  if (value !== null && value !== undefined && value !== "") target[key] = value;
}

const hhmm = (m: number) => `${String(Math.trunc(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/* ------------------------------------------------------------------ read --- */

async function document(db: Db, userId: string) {
  const role = await needRole(db, userId);
  await ensureProfile(db, userId);
  await recompute(db, userId);
  const id = { userId };
  const [u] = await rows<{ full_name: string | null; location: string | null; short_bio: string | null }>(
    db,
    "SELECT full_name, location, short_bio FROM gcode_users WHERE user_id = :userId::numeric",
    id,
  );
  const [p] = await rows<{ headline: string | null; pitch: string | null; engagement: string | null; display_name: string | null; published: string }>(
    db,
    "SELECT headline, pitch, engagement, display_name, published FROM gcode_profiles WHERE user_id = :userId::numeric",
    id,
  );
  const firstContact = () =>
    rows<{ name: string | null; email: string | null; phone: string | null }>(
      db,
      "SELECT name, email, phone FROM gcode_profile_contacts WHERE user_id = :userId::numeric ORDER BY sort_order, id LIMIT 1",
      id,
    );

  const fields: Record<string, unknown> = {};
  put(fields, "fullName", u.full_name);
  put(fields, "location", u.location);
  if (role === "expert" || role === "intern") {
    put(fields, "currentTitle", p.headline);
    put(fields, "bio", u.short_bio);
    put(fields, "pitch", p.pitch);
    if (role === "expert") put(fields, "engagement", p.engagement?.toLowerCase());
  } else if (role === "startup") {
    put(fields, "pitch", p.pitch);
    const [d] = await rows<Record<string, string | number | null>>(
      db,
      `SELECT st.name AS stage, fs.name AS funding, d.team_size, d.linkedin_url, d.public_domain, dm.name AS industry
         FROM gcode_startup_details d
         LEFT JOIN gcode_domains dm ON dm.id = d.domain_id
         LEFT JOIN gcode_startup_stages st ON st.id = d.stage_id
         LEFT JOIN gcode_funding_statuses fs ON fs.id = d.funding_id
        WHERE d.user_id = :userId::numeric`,
      id,
    );
    if (d) {
      put(fields, "stage", d.stage);
      put(fields, "funding", d.funding);
      put(fields, "teamSize", d.team_size === null ? null : String(d.team_size));
      put(fields, "industry", d.industry);
      put(fields, "linkedin", d.linkedin_url);
      put(fields, "domain", d.public_domain);
    }
  } else {
    put(fields, "instName", p.display_name);
    put(fields, "about", u.short_bio);
    const [d] = await rows<{ website: string | null; institution_type: string | null }>(
      db,
      `SELECT d.website, t.name AS institution_type
         FROM gcode_institution_details d LEFT JOIN gcode_institution_types t ON t.id = d.institution_type_id
        WHERE d.user_id = :userId::numeric`,
      id,
    );
    if (d) {
      put(fields, "website", d.website);
      put(fields, "instType", d.institution_type);
    }
    const [c] = await firstContact();
    if (c) {
      put(fields, "cName", c.name);
      put(fields, "cEmail", c.email);
      put(fields, "cPhone", c.phone);
    }
  }

  const names = async (sql: string) => (await rows<{ name: string }>(db, sql, id)).map((r) => r.name);
  const lists = {
    domains: await names(
      "SELECT d.name FROM gcode_expert_domains e JOIN gcode_domains d ON d.id = e.domain_id WHERE e.user_id = :userId::numeric ORDER BY d.sort_order",
    ),
    skills: await names(
      `SELECT s.name FROM gcode_profile_skills ps JOIN gcode_skills s ON s.id = ps.skill_id WHERE ps.user_id = :userId::numeric ORDER BY s.name COLLATE "C"`,
    ),
    career: await rows(
      db,
      `SELECT coalesce(title, '') AS "title", coalesce(organisation, '') AS "org", coalesce(period_text, '') AS "period",
              coalesce(description, '') AS "desc"
         FROM gcode_profile_career WHERE user_id = :userId::numeric ORDER BY sort_order, id`,
      id,
    ),
    education: await rows(
      db,
      `SELECT coalesce(institution, '') AS "institution", coalesce(degree, '') AS "degree", coalesce(period_text, '') AS "period"
         FROM gcode_profile_education WHERE user_id = :userId::numeric ORDER BY sort_order, id`,
      id,
    ),
    projects: await rows(
      db,
      `SELECT coalesce(title, '') AS "title", coalesce(description, '') AS "desc", coalesce(link, '') AS "link"
         FROM gcode_fresher_projects WHERE user_id = :userId::numeric ORDER BY sort_order, id`,
      id,
    ),
    contacts:
      role === "startup"
        ? await rows(
            db,
            `SELECT coalesce(name, '') AS "name", coalesce(role_title, '') AS "role", coalesce(email, '') AS "email",
                    coalesce(phone, '') AS "phone"
               FROM gcode_profile_contacts WHERE user_id = :userId::numeric ORDER BY sort_order, id`,
            id,
          )
        : [],
  };

  const hours = await rows<{ service_id: number; weekday: number; start_min: number; end_min: number }>(
    db,
    `SELECT a.service_id, a.weekday, a.start_min, a.end_min FROM gcode_service_availability a
       JOIN gcode_services s ON s.id = a.service_id WHERE s.user_id = :userId::numeric`,
    id,
  );
  const services = (
    await rows<{
      id: number; type_name: string | null; description: string | null; duration_min: number; buffer_min: number;
      rate_minor: number | null; window_mode: string; window_start: string | null; window_end: string | null;
    }>(
      db,
      `SELECT s.id, t.name AS type_name, s.description, s.duration_min, s.buffer_min, s.rate_minor, s.window_mode,
              to_char(s.window_start, 'YYYY-MM-DD') AS window_start, to_char(s.window_end, 'YYYY-MM-DD') AS window_end
         FROM gcode_services s LEFT JOIN gcode_service_types t ON t.id = s.service_type_id
        WHERE s.user_id = :userId::numeric ORDER BY s.sort_order, s.id`,
      id,
    )
  ).map((s) => ({
    type: s.type_name ?? "",
    contribution: s.description ?? "",
    duration: s.duration_min === 60 ? "1 hr" : `${s.duration_min} min`,
    buffer: s.buffer_min === 0 ? "No buffer" : `${s.buffer_min} min`,
    rate: s.rate_minor === null ? "" : String(Math.trunc(Number(s.rate_minor) / 100)),
    mode: s.window_mode.toLowerCase(),
    from: s.window_start ?? "",
    to: s.window_end ?? "",
    days: Object.fromEntries(
      WEEK.map((name, i) => {
        const open = hours.find((h) => h.service_id === s.id && h.weekday === i);
        return [name, open ? { on: true, s: hhmm(open.start_min), e: hhmm(open.end_min) } : { on: false, s: "10:00", e: "12:00" }];
      }),
    ),
  }));

  const daysOff = await rows(
    db,
    `SELECT to_char(date_from, 'YYYY-MM-DD') AS "from", to_char(date_to, 'YYYY-MM-DD') AS "to"
       FROM gcode_days_off WHERE user_id = :userId::numeric ORDER BY date_from`,
    id,
  );
  const files = Object.fromEntries(
    (
      await rows<{ kind: string; name: string; public_key: string; object_url: string | null }>(
        db,
        "SELECT kind, name, public_key, object_url FROM gcode_profile_files WHERE user_id = :userId::numeric",
        id,
      )
    ).map((f) => [f.kind, { name: f.name, url: f.object_url ?? fileUrl(f.public_key) }]),
  );

  const [money] = await rows<{ payout: number; enabled: number }>(
    db,
    "SELECT (SELECT count(*) FROM gcode_payout_accounts WHERE user_id = :userId::numeric) AS payout, gcode_payments_enabled() AS enabled",
    id,
  );
  const published = p.published === "Y";
  let publicSlug: string | undefined;
  if (published && role === "expert") {
    const [row] = await rows<{ slug: string }>(db, "SELECT gcode_public_slug(:userId::numeric) AS slug", id);
    publicSlug = row.slug;
  }

  return {
    role,
    fields,
    lists,
    services,
    daysOff,
    files,
    published,
    ...(publicSlug ? { publicSlug } : {}),
    payoutSet: Number(money.payout) > 0,
    paymentsEnabled: Number(money.enabled) === 1,
  };
}

/* ----------------------------------------------------------------- write --- */

async function idByName(db: Db, table: string, name: string | null, unknown: string): Promise<number | null> {
  if (name === null) return null;
  const row = await db.queryOne<{ id: number }>(`SELECT id FROM ${table} WHERE name = :name`, { name });
  if (!row) throw bad(unknown);
  return row.id;
}
const domainId = (db: Db, name: string | null) => idByName(db, "gcode_domains", name, "Unknown domain");

const clear = (db: Db, table: string, userId: string) => db.execute(`DELETE FROM ${table} WHERE user_id = :userId::numeric`, { userId });

async function saveSkills(db: Db, userId: string, o: Body) {
  const skills = list(o, "skills", 30, "At most 30 skills");
  if (!skills) return;
  await clear(db, "gcode_profile_skills", userId);
  for (const raw of skills) {
    const name = typeof raw === "string" ? raw.trim() : "";
    if (!name || [...name].length > 40) throw bad("Skills must be 1 to 40 characters");
    // a skill typed for the first time waits for approval before it is suggested to anyone else
    await db.execute("INSERT INTO gcode_skills (name, status, created_by) VALUES (:name, 'PENDING', :userId::numeric) ON CONFLICT DO NOTHING", {
      name,
      userId,
    });
    await db.execute(
      `INSERT INTO gcode_profile_skills (user_id, skill_id)
       SELECT :userId::numeric, id FROM gcode_skills WHERE name_key = lower(:name) ON CONFLICT DO NOTHING`,
      { userId, name },
    );
  }
}

async function saveDomains(db: Db, userId: string, o: Body) {
  const domains = list(o, "domains", 10, "At most 10 domains");
  if (!domains) return;
  await clear(db, "gcode_expert_domains", userId);
  for (const raw of domains) {
    const domain = await domainId(db, typeof raw === "string" && raw.trim() ? raw.trim() : null);
    if (domain === null) throw bad("Unknown domain");
    await db.execute("INSERT INTO gcode_expert_domains (user_id, domain_id) VALUES (:userId::numeric, :domain) ON CONFLICT DO NOTHING", {
      userId,
      domain,
    });
  }
}

/** A list saved as a whole: [body key, column, longest]. The order given is the order kept. */
async function saveRows(db: Db, userId: string, o: Body, key: string, max: number, tooMany: string, table: string, columns: [string, string, number][]) {
  const entries = list(o, key, max, tooMany);
  if (!entries) return;
  await clear(db, table, userId);
  for (const [i, raw] of entries.entries()) {
    const entry = item(raw);
    const values = Object.fromEntries(columns.map(([from, column, longest]) => [column, str(entry, from, longest)]));
    await db.execute(
      `INSERT INTO ${table} (user_id, ${columns.map(([, c]) => c).join(", ")}, sort_order)
       VALUES (:userId::numeric, ${columns.map(([, c]) => `:${c}`).join(", ")}, :sort)`,
      { userId, ...values, sort: i },
    );
  }
}

async function saveServices(db: Db, userId: string, o: Body) {
  const services = list(o, "services", 10, "At most 10 services");
  if (services) {
    await clear(db, "gcode_services", userId);
    for (const [i, raw] of services.entries()) {
      const s = item(raw);
      const type = await idByName(db, "gcode_service_types", str(s, "type", 120), "Unknown service type");
      const duration = DURATIONS[str(s, "duration", 20) ?? ""];
      if (duration === undefined) throw bad("Invalid session length");
      const buffer = BUFFERS[str(s, "buffer", 20) ?? ""];
      if (buffer === undefined) throw bad("Invalid buffer");
      const rateText = str(s, "rate", 6);
      if (rateText !== null && !(/^[0-9]{1,6}$/.test(rateText) && Number(rateText) <= 100000)) throw bad("Invalid rate");
      const mode = str(s, "mode", 10)?.toLowerCase() === "until" ? "UNTIL" : "ROLLING";
      const [created] = await rows<{ id: number }>(
        db,
        `INSERT INTO gcode_services (user_id, service_type_id, description, duration_min, buffer_min, rate_minor,
                                     window_mode, window_start, window_end, sort_order)
         VALUES (:userId::numeric, :type, :description, :duration, :buffer, :rate, :mode, :starts::date, :ends::date, :sort)
         RETURNING id`,
        {
          userId, type, description: str(s, "contribution", 500), duration, buffer,
          rate: rateText === null ? null : Number(rateText) * 100, mode,
          starts: day(str(s, "from", 10)), ends: day(str(s, "to", 10)), sort: i,
        },
      );
      const week = s.days;
      if (!isObject(week)) throw bad("Missing weekly hours");
      for (const [weekday, name] of WEEK.entries()) {
        const hours = week[name];
        if (!isObject(hours)) throw bad("Missing weekly hours");
        if (hours.on !== true) continue;
        const start = minutes(hours.s);
        const end = minutes(hours.e);
        if (end <= start) throw bad("End time must be after start time");
        await db.execute("INSERT INTO gcode_service_availability (service_id, weekday, start_min, end_min) VALUES (:service, :weekday, :start, :end)", {
          service: created.id, weekday, start, end,
        });
      }
    }
  }
  const daysOff = list(o, "daysOff", 50, "At most 50 days-off entries");
  if (!daysOff) return;
  await clear(db, "gcode_days_off", userId);
  for (const raw of daysOff) {
    const entry = item(raw);
    const from = day(str(entry, "from", 10));
    const to = day(str(entry, "to", 10));
    if (from === null || to === null) throw bad("Dates must be YYYY-MM-DD");
    if (to < from) throw bad("A days-off range ends before it starts");
    await db.execute("INSERT INTO gcode_days_off (user_id, date_from, date_to) VALUES (:userId::numeric, :starts::date, :ends::date)", {
      userId, starts: from, ends: to,
    });
  }
}

/** Fields kept on the user or the profile row: [body key, table, column, longest]. */
const PLAIN: [string, "gcode_users" | "gcode_profiles", string, number][] = [
  ["location", "gcode_users", "location", 120],
  ["currentTitle", "gcode_profiles", "headline", 120],
  ["pitch", "gcode_profiles", "pitch", 300],
  ["bio", "gcode_users", "short_bio", 600],
  ["about", "gcode_users", "short_bio", 800], // the institution's "About" uses the same column
];

/** `column = value` on the caller's own row. Table and column names are only ever ones written in this file. */
async function set(db: Db, table: string, column: string, value: string | number | null, userId: string) {
  const touched = table === "gcode_users" ? `, updated_at = ${UTC_NOW}` : "";
  await db.execute(`UPDATE ${table} SET ${column} = :value${touched} WHERE user_id = :userId::numeric`, { value, userId });
}

async function saveCompany(db: Db, userId: string, o: Body) {
  await db.execute("INSERT INTO gcode_startup_details (user_id) VALUES (:userId::numeric) ON CONFLICT DO NOTHING", { userId });
  const save = (column: string, value: string | number | null) => set(db, "gcode_startup_details", column, value, userId);
  if (has(o, "stage")) await save("stage_id", await idByName(db, "gcode_startup_stages", str(o, "stage", 60), "Unknown startup stage"));
  if (has(o, "funding")) await save("funding_id", await idByName(db, "gcode_funding_statuses", str(o, "funding", 60), "Unknown funding status"));
  if (has(o, "teamSize")) {
    const size = str(o, "teamSize", 6);
    if (size !== null && !/^[1-9][0-9]{0,5}$/.test(size)) throw bad("Invalid team size");
    await save("team_size", size === null ? null : Number(size));
  }
  if (has(o, "industry")) await save("domain_id", await domainId(db, str(o, "industry", 100)));
  if (has(o, "linkedin")) await save("linkedin_url", str(o, "linkedin", 300));
  if (has(o, "domain")) await save("public_domain", str(o, "domain", 300));
}

async function saveSection(db: Db, userId: string, section: string, body: Body) {
  const role = await needRole(db, userId);
  if (!SECTIONS[role].includes(section)) throw new ServiceError(404, "Unknown section");
  // "fields" and "lists" are how the document is read back; their keys may come in either nested or flat
  const o: Body = { ...body };
  for (const group of ["fields", "lists"]) {
    if (!has(o, group)) continue;
    const inner = o[group];
    if (!isObject(inner)) throw bad(`"${group}" must be an object`);
    delete o[group];
    Object.assign(o, inner);
  }
  await ensureProfile(db, userId);
  if (has(o, "fullName")) {
    const name = str(o, "fullName", 100);
    if (name === null) throw bad("Name can't be empty");
    await set(db, "gcode_users", "full_name", name, userId);
  }
  for (const [key, table, column, longest] of PLAIN) {
    if (has(o, key)) await set(db, table, column, str(o, key, longest), userId);
  }
  if (has(o, "engagement")) {
    let value = str(o, "engagement", 10)?.toUpperCase() ?? null;
    if (value === "PAID" || value === "FREE") value = "PROVIDER";
    if (value !== null && value !== "PROVIDER" && value !== "COMMUNITY") throw bad("Invalid participation");
    await set(db, "gcode_profiles", "engagement", value, userId);
  }

  if (section === "expertise") {
    await saveDomains(db, userId, o);
    await saveSkills(db, userId, o);
  } else if (section === "profile") {
    await saveSkills(db, userId, o);
  } else if (section === "journey") {
    await saveRows(db, userId, o, "career", 20, "At most 20 roles", "gcode_profile_career", [
      ["title", "title", 120], ["org", "organisation", 120], ["period", "period_text", 60], ["desc", "description", 500],
    ]);
    await saveRows(db, userId, o, "education", 20, "At most 20 entries", "gcode_profile_education", [
      ["institution", "institution", 150], ["degree", "degree", 120], ["period", "period_text", 60],
    ]);
  } else if (section === "projects") {
    await saveRows(db, userId, o, "projects", 20, "At most 20 projects", "gcode_fresher_projects", [
      ["title", "title", 120], ["desc", "description", 500], ["link", "link", 300],
    ]);
  } else if (section === "team") {
    await saveRows(db, userId, o, "contacts", 10, "At most 10 contacts", "gcode_profile_contacts", [
      ["name", "name", 100], ["role", "role_title", 100], ["email", "email", 254], ["phone", "phone", 20],
    ]);
  } else if (section === "services") {
    await saveServices(db, userId, o);
  } else if (section === "company") {
    await saveCompany(db, userId, o);
  } else if (section === "info") {
    await db.execute("INSERT INTO gcode_institution_details (user_id) VALUES (:userId::numeric) ON CONFLICT DO NOTHING", { userId });
    if (has(o, "instName")) await set(db, "gcode_profiles", "display_name", str(o, "instName", 150), userId);
    if (has(o, "instType")) {
      const type = await idByName(db, "gcode_institution_types", str(o, "instType", 60), "Unknown institution type");
      await set(db, "gcode_institution_details", "institution_type_id", type, userId);
    }
    if (has(o, "website")) await set(db, "gcode_institution_details", "website", str(o, "website", 300), userId);
  } else if (section === "contact") {
    await clear(db, "gcode_profile_contacts", userId);
    const name = str(o, "cName", 100);
    const email = str(o, "cEmail", 254);
    const phone = str(o, "cPhone", 20);
    if (name !== null || email !== null || phone !== null) {
      await db.execute("INSERT INTO gcode_profile_contacts (user_id, name, email, phone, sort_order) VALUES (:userId::numeric, :name, :email, :phone, 0)", {
        userId, name, email, phone,
      });
    }
  }
  await db.execute(`UPDATE gcode_profiles SET updated_at = ${UTC_NOW} WHERE user_id = :userId::numeric`, { userId });
  await recompute(db, userId);
}

async function setPublished(db: Db, userId: string, publish: boolean) {
  await needRole(db, userId);
  await ensureProfile(db, userId);
  await recompute(db, userId);
  if (!publish) {
    await db.execute(`UPDATE gcode_profiles SET published = 'N', published_at = NULL, updated_at = ${UTC_NOW} WHERE user_id = :userId::numeric`, { userId });
    return;
  }
  const row = await db.queryOne<{ completeness: number; off: number }>(
    `SELECT completeness, CASE WHEN deactivated_at IS NULL THEN 0 ELSE 1 END AS off FROM gcode_profiles WHERE user_id = :userId::numeric`,
    { userId },
  );
  if (!row || row.completeness < 100) throw new ServiceError(409, "Finish your profile before you publish");
  if (row.off === 1) throw new ServiceError(409, "Reactivate your account before you publish");
  await db.execute(
    `UPDATE gcode_profiles SET published = 'Y', published_at = coalesce(published_at, now()), updated_at = ${UTC_NOW} WHERE user_id = :userId::numeric`,
    { userId },
  );
}

/** The private facts sign-up collected. Only the last four digits of the phone number ever leave. */
async function account(db: Db, userId: string) {
  const u = await db.queryOne<{ full_name: string; email: string; phone: string | null; verified: string | null; since: string | null; off: number }>(
    `SELECT u.full_name, u.email, u.phone, u.is_phone_verified AS verified, to_char(u.created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS since,
            (SELECT count(*) FROM gcode_profiles p WHERE p.user_id = u.user_id AND p.deactivated_at IS NOT NULL) AS off
       FROM gcode_users u WHERE u.user_id = :userId::numeric`,
    { userId },
  );
  if (!u) throw new ServiceError(404, "Unauthorized");
  const digits = (u.phone ?? "").replace(/[^0-9]/g, "");
  return {
    name: u.full_name,
    email: u.email,
    phoneLast4: digits.length >= 4 ? digits.slice(-4) : null,
    phoneVerified: u.verified === "Y",
    deactivated: Number(u.off) > 0,
    memberSince: u.since,
  };
}

async function setActive(db: Db, userId: string, active: boolean) {
  await needRole(db, userId);
  await ensureProfile(db, userId);
  await db.execute(
    active
      ? `UPDATE gcode_profiles SET deactivated_at = NULL, updated_at = ${UTC_NOW} WHERE user_id = :userId::numeric`
      : `UPDATE gcode_profiles SET deactivated_at = coalesce(deactivated_at, now()), published = 'N', published_at = NULL,
                updated_at = ${UTC_NOW} WHERE user_id = :userId::numeric`,
    { userId },
  );
  return account(db, userId);
}

const HEADS: Record<string, string> = { "image/png": "89504e47", "image/jpeg": "ffd8ff", "application/pdf": "255044462d" };

async function saveFile(db: Db, userId: string, kind: string, o: Body) {
  const role = await needRole(db, userId);
  const allowed = kind === "photo" || (kind === "deck" && role === "startup") || ((kind === "banner" || kind === "logo") && role === "institute");
  if (!allowed) throw new ServiceError(404, "Unknown upload");
  const name = str(o, "name", 200)?.replace(/[^A-Za-z0-9._-]/g, "-") ?? null;
  const mime = str(o, "contentType", 50);
  if (name === null || mime === null) throw bad("Missing file name or type");
  const deck = kind === "deck";
  if (deck ? mime !== "application/pdf" : mime !== "image/png" && mime !== "image/jpeg") throw bad("That file type is not allowed here");

  let content: Buffer | null = null;
  let object: string | null = null;
  if (has(o, "url")) {
    // the app has already put the photo in object storage; only an address under the configured bucket is accepted
    if (kind !== "photo") throw bad("That file type is not allowed here");
    object = str(o, "url", 500);
    const base = await db.queryOne<{ secret_value: string }>("SELECT secret_value FROM gcode_app_secrets WHERE secret_name = 'PROFILE_PHOTO_BASE_URL'");
    if (!base?.secret_value) throw bad("Photo storage is not configured (setting PROFILE_PHOTO_BASE_URL)");
    if (object === null || !object.startsWith(base.secret_value)) throw bad("Unknown photo address");
  } else {
    const data = typeof o.data === "string" ? o.data.replace(/[^A-Za-z0-9+/=]/g, "") : "";
    if (!data.length || data.length % 4 !== 0) throw bad("File data is not valid base64");
    content = Buffer.from(data, "base64");
    if (!content.length || content.length > (deck ? MAX_DECK : MAX_IMAGE)) throw bad("File is empty or too large");
    if (!content.subarray(0, 8).toString("hex").startsWith(HEADS[mime])) throw bad("File content does not match its type");
  }

  await ensureProfile(db, userId);
  const key = randomBytes(16).toString("hex");
  await db.execute(
    `INSERT INTO gcode_profile_files (user_id, kind, name, mime, content, object_url, public_key)
     VALUES (:userId::numeric, :kind, :name, :mime, :content, :object, :key)
     ON CONFLICT (user_id, kind) DO UPDATE SET name = excluded.name, mime = excluded.mime, content = excluded.content,
       object_url = excluded.object_url, public_key = excluded.public_key, created_at = ${UTC_NOW}`,
    { userId, kind, name, mime, content, object, key },
  );
  if (kind === "photo") await set(db, "gcode_users", "profile_photo_url", object ?? fileUrl(key), userId);
  if (kind === "banner") await set(db, "gcode_users", "banner_image_url", fileUrl(key), userId);
  await recompute(db, userId);
}

/** Up to 8 approved skills that start with the term, or have a word that does. */
async function searchSkills(db: Db, term: string | null): Promise<string[]> {
  const q = [...(term ?? "")].slice(0, 40).join("").trim().toLowerCase();
  if (!q) return [];
  const escaped = q.replace(/[\\%_]/g, "\\$&");
  const found = await rows<{ name: string }>(
    db,
    `SELECT name FROM gcode_skills
      WHERE status = 'APPROVED' AND (name_key LIKE :starts ESCAPE '\\' OR name_key LIKE :word ESCAPE '\\')
      ORDER BY CASE WHEN name_key LIKE :starts ESCAPE '\\' THEN 0 ELSE 1 END, name_key COLLATE "C"
      LIMIT 8`,
    { starts: `${escaped}%`, word: `% ${escaped}%` },
  );
  return found.map((r) => r.name);
}

const OK = { ok: true };

export const profileService = {
  me: (userId: string) => transaction((db) => document(db, userId)),
  save: (userId: string, section: string, body: Body) => transaction(async (db) => (await saveSection(db, userId, section, body), OK)),
  saveFile: (userId: string, kind: string, body: Body) => transaction(async (db) => (await saveFile(db, userId, kind, body), OK)),
  publish: (userId: string, publish: boolean) => transaction(async (db) => (await setPublished(db, userId, publish), OK)),
  account: (userId: string) => transaction((db) => account(db, userId)),
  setActive: (userId: string, active: boolean) => transaction((db) => setActive(db, userId, active)),
  skills: (term: string | null) => transaction((db) => searchSkills(db, term)),
};
