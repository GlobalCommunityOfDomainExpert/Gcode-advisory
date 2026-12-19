// npm run local:setup — (re)creates the local test database from the SQL in docs/sql/postgres. Safe: it only ever talks to
// the local Docker container, and drops only the database named in ./env.mjs.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { CONTAINER, DATABASE } from "./env.mjs";

const docker = (args, input) => execFileSync("docker", args, { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
const psql = (db, sql, strict = true) => docker(["exec", "-i", CONTAINER, "psql", "-q", "-U", "advisory", "-d", db, ...(strict ? ["-v", "ON_ERROR_STOP=1"] : [])], sql);
const file = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

try {
  docker(["start", CONTAINER]);
} catch {
  console.log("Creating the Postgres container…");
  docker(["run", "-d", "--name", CONTAINER, "-e", "POSTGRES_USER=advisory", "-e", "POSTGRES_PASSWORD=advisory_local", "-e", "POSTGRES_DB=advisory", "-p", "127.0.0.1:15433:5432", "postgres:17"]);
}
for (let i = 0; ; i++) {
  try {
    docker(["exec", CONTAINER, "pg_isready", "-U", "advisory"]);
    break;
  } catch (e) {
    if (i > 30) throw e;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

psql("advisory", `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE);`);
psql("advisory", `CREATE DATABASE ${DATABASE};`);

// user ids are uuid on the shared database
const uuid = (sql) => sql.replace(/numeric\(39,0\)/g, "uuid").replace(/DEFAULT gcode_new_user_id\(\)/g, "DEFAULT gen_random_uuid()").replace(/p_user_id numeric/g, "p_user_id uuid");
psql(DATABASE, uuid(file("docs/sql/postgres/schema.sql")));
psql(DATABASE, uuid(file("docs/sql/postgres/functions.sql")));
psql(DATABASE, file("docs/sql/postgres/02_opportunities_2026-12-18.sql"));
psql(DATABASE, file("docs/sql/postgres/03_profile_categories_2026-12-18.sql"));
// the shared rate-limit package counts here; its DDL lives in the Events repo, so only the local copy is made here
psql(DATABASE, "CREATE TABLE IF NOT EXISTS gcode_rate_limits (bucket_key varchar(120) PRIMARY KEY, window_start timestamptz NOT NULL, hits integer NOT NULL);");

// pick lists (roles, domains, skills, session types, booking reasons, policy rules), if an older local copy has them
const LISTS = ["roles", "domains", "skills", "service_types", "booking_reasons", "policy_rules", "funding_statuses", "startup_stages", "institution_types"];
for (const table of LISTS) {
  try {
    const dump = docker(["exec", CONTAINER, "pg_dump", "-U", "advisory", "-d", "advisory", "--data-only", "--column-inserts", "-t", `advisory.gcode_${table}`]);
    const inserts = dump.split("\n").filter((l) => l.startsWith("INSERT INTO")).join("\n").replace(/INSERT INTO advisory\./g, "INSERT INTO public.");
    if (inserts) psql(DATABASE, inserts);
  } catch (e) {
    console.warn(`Pick list ${table} not copied: ${String(e.stderr || e.message).split("\n")[0]}`);
  }
}
// copied rows keep their ids, so each identity sequence moves past them
psql(DATABASE, `DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND is_identity = 'YES' LOOP
    EXECUTE format('SELECT setval(pg_get_serial_sequence(%L, %L), coalesce(max(%I), 0) + 1, false) FROM %I', r.table_name, r.column_name, r.column_name, r.table_name);
  END LOOP;
END $$;`);
// without an older copy the few lists the screens need are still filled
psql(DATABASE, `INSERT INTO gcode_domains (name) SELECT v FROM (VALUES ('Consulting'), ('Finance'), ('Education'), ('Information Technology (IT)')) t(v) WHERE NOT EXISTS (SELECT 1 FROM gcode_domains);
INSERT INTO gcode_skills (name, status) SELECT 'SQL', 'APPROVED' WHERE NOT EXISTS (SELECT 1 FROM gcode_skills);`);
psql(DATABASE, file("scripts/local/seed.sql"));
console.log(`Local database "${DATABASE}" is ready. Start the app with: npm run local:dev`);
