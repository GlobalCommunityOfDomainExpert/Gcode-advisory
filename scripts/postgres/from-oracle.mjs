/**
 * Builds the Advisory schema in Postgres from the Oracle catalogue, copies the rows and compares them.
 * Oracle is only read. The Postgres schema must not exist yet (--reset drops it first).
 * PG_SCHEMA=public is shared with other apps: it is never dropped, and the run stops if one of our names is taken.
 * Everything written to Postgres is one transaction: a failed or stopped run leaves nothing behind.
 *
 *   ORA_USER ORA_PASSWORD ORA_CONNECT_STRING  source
 *   PG_URL                                    target
 *   PG_SCHEMA                                 target schema (default: advisory)
 *
 * node scripts/postgres/from-oracle.mjs [--reset] [--ddl docs/sql/postgres/schema.sql]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import oracledb from "oracledb";
import pg from "pg";

const SCHEMA = process.env.PG_SCHEMA || "advisory";
const reset = process.argv.includes("--reset");
const ddlPath = process.argv.includes("--ddl") ? process.argv[process.argv.indexOf("--ddl") + 1] : null;
/** Created, but never copied: keys and secrets are set per environment. */
const NO_DATA = new Set(["gcode_app_secrets"]);

const shared = SCHEMA === "public";
if (shared && reset) throw new Error("--reset would drop everything in public");

for (const name of ["ORA_USER", "ORA_PASSWORD", "ORA_CONNECT_STRING", "PG_URL"]) {
  if (!process.env[name]) throw new Error(`Set ${name}`);
}
if (!/^[a-z_][a-z0-9_]*$/.test(SCHEMA)) throw new Error("PG_SCHEMA must be a plain lower-case name");

oracledb.fetchAsString = [oracledb.CLOB];
oracledb.fetchAsBuffer = [oracledb.BLOB];
const ora = await oracledb.getConnection({ user: process.env.ORA_USER, password: process.env.ORA_PASSWORD, connectString: process.env.ORA_CONNECT_STRING });
const db = new pg.Client({ connectionString: process.env.PG_URL });
await db.connect();

const q = async (sql) => (await ora.execute(sql, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT })).rows;
const low = (s) => s.toLowerCase();
const problems = [];
const ddl = [];

/** Oracle expression (default, check, index) to Postgres. */
function expr(text) {
  return text
    .trim()
    .replace(/"([A-Z0-9_$#]+)"/g, (_, id) => low(id))
    .replace(/\bSYS_EXTRACT_UTC\s*\(\s*SYSTIMESTAMP\s*\)/gi, "(now() at time zone 'utc')")
    .replace(/\bCAST\s*\(\s*SYSTIMESTAMP\s+AT\s+TIME\s+ZONE\s+'UTC'\s+AS\s+TIMESTAMP\s*\)/gi, "(now() at time zone 'utc')")
    .replace(/\b(SYSTIMESTAMP|SYSDATE|CURRENT_TIMESTAMP)\b/gi, "(now() at time zone 'utc')")
    .replace(/\bTO_NUMBER\s*\(\s*SYS_GUID\s*\(\s*\)\s*,\s*'X+'\s*\)/gi, "(('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 15))::bit(60)::bigint)")
    .replace(/\b(LOWER\s*\(\s*)?RAWTOHEX\s*\(\s*SYS_GUID\s*\(\s*\)\s*\)/gi, (_, l) => `${l ?? "upper("}replace(gen_random_uuid()::text, '-', '')`)
    .replace(/\bSYS_GUID\s*\(\s*\)/gi, "upper(replace(gen_random_uuid()::text, '-', ''))")
    .replace(/\bSYS_CONTEXT\s*\(\s*'USERENV'\s*,\s*'SESSION_USER'\s*\)/gi, "current_user")
    .replace(/\bNVL\s*\(/gi, "coalesce(")
    // Oracle needs this to index a time-zone column; timestamptz is indexed as it is
    .replace(/\bSYS_EXTRACT_UTC\s*\(([^()]*)\)/gi, "$1")
    .replace(/\bREGEXP_LIKE\s*\(\s*([a-z0-9_]+)\s*,\s*('(?:[^']|'')*')\s*\)/gi, "($1 ~ $2)");
}

/** Columns that hold a GCODE_USERS id: Oracle makes those from a GUID, up to 39 digits. */
const USER_ID = /^((.*_)?(user|requester|expert|rater|ratee|reporter)_id|.*_by)$/i;

function columnType(c) {
  const t = c.DATA_TYPE;
  if (t === "NUMBER") {
    if (c.DATA_PRECISION === null && USER_ID.test(c.COLUMN_NAME)) return "numeric(39,0)";
    // every other id is a counter: Postgres wants an integer type for identity columns and matching types on foreign keys
    if (c.DATA_PRECISION === null && /^(id|.*_id)$/i.test(c.COLUMN_NAME)) return "bigint";
    if (c.DATA_PRECISION === null) return c.DATA_SCALE === 0 ? "numeric(38,0)" : "numeric";
    if (c.DATA_SCALE > 0) return `numeric(${c.DATA_PRECISION},${c.DATA_SCALE})`;
    return c.DATA_PRECISION <= 9 ? "integer" : c.DATA_PRECISION <= 18 ? "bigint" : `numeric(${c.DATA_PRECISION},0)`;
  }
  if (t === "VARCHAR2" || t === "NVARCHAR2") return `varchar(${c.CHAR_LENGTH})`;
  if (t === "CHAR" || t === "NCHAR") return `char(${c.CHAR_LENGTH})`;
  if (t === "CLOB" || t === "NCLOB") return "text";
  if (t === "BLOB" || t === "RAW") return "bytea";
  if (t === "DATE") return "timestamp(0)";
  if (/^TIMESTAMP\(\d\) WITH (LOCAL )?TIME ZONE$/.test(t)) return `timestamptz(${t[10]})`;
  if (/^TIMESTAMP\(\d\)$/.test(t)) return `timestamp(${t[10]})`;
  if (t === "BINARY_DOUBLE" || t === "FLOAT") return "double precision";
  throw new Error(`No Postgres type for ${t} (${c.TABLE_NAME}.${c.COLUMN_NAME})`);
}

/** Runs one statement; a failure is reported at the end instead of hiding the rest. */
/** A failed statement is undone on its own, so the run can go on and report every problem. */
async function step(work) {
  await db.query("SAVEPOINT step");
  try {
    await work();
    await db.query("RELEASE SAVEPOINT step");
  } catch (err) {
    await db.query("ROLLBACK TO SAVEPOINT step");
    throw err;
  }
}

async function run(sql) {
  ddl.push(`${sql};`);
  try {
    await step(() => db.query(sql));
  } catch (err) {
    problems.push(`${err.message}\n    ${sql.replace(/\s+/g, " ").slice(0, 300)}`);
  }
}

await ora.execute("SET TRANSACTION READ ONLY"); // one consistent picture of the source

const tables = (await q("SELECT table_name FROM user_tables WHERE table_name LIKE 'GCODE%' ORDER BY 1")).map((r) => r.TABLE_NAME);
const columns = await q(`SELECT table_name, column_name, data_type, data_precision, data_scale, char_length, nullable, data_default, virtual_column, identity_column
  FROM user_tab_cols WHERE table_name LIKE 'GCODE%' AND hidden_column = 'NO' ORDER BY table_name, column_id`);
const constraints = await q(`SELECT c.constraint_name, c.constraint_type, c.table_name, c.search_condition_vc, c.r_constraint_name, c.delete_rule, c.generated,
    (SELECT LISTAGG(k.column_name, ',') WITHIN GROUP (ORDER BY k.position) FROM user_cons_columns k WHERE k.constraint_name = c.constraint_name) AS cols
  FROM user_constraints c WHERE c.table_name LIKE 'GCODE%' AND c.constraint_type IN ('P','U','C','R') ORDER BY c.table_name, c.constraint_name`);
const indexes = await q(`SELECT i.index_name, i.table_name, i.uniqueness, c.column_position, c.column_name, c.descend, e.column_expression
  FROM user_indexes i JOIN user_ind_columns c ON c.index_name = i.index_name
  LEFT JOIN user_ind_expressions e ON e.index_name = c.index_name AND e.column_position = c.column_position
  WHERE i.table_name LIKE 'GCODE%' AND i.index_type <> 'LOB'
    AND NOT EXISTS (SELECT 1 FROM user_constraints k WHERE k.index_name = i.index_name AND k.constraint_type IN ('P','U'))
  ORDER BY i.index_name, c.column_position`);
const sequences = await q("SELECT sequence_name, last_number, increment_by FROM user_sequences WHERE sequence_name NOT LIKE 'ISEQ$$%' ORDER BY 1");

await db.query("BEGIN");
if (shared) {
  const taken = await db.query(`SELECT relname AS name FROM pg_class WHERE relnamespace = 'public'::regnamespace AND (relname ~* '^(v_)?gcode' OR relname = 'dual')
    UNION SELECT proname FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND (proname ~* '^gcode' OR proname IN ('to_number', 'sys_extract_utc'))`);
  if (taken.rows.length) throw new Error(`Already in public: ${taken.rows.map((r) => r.name).join(", ")}`);
} else {
  if (reset) await db.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await db.query(`CREATE SCHEMA ${SCHEMA}`);
}
await db.query(`SET search_path TO ${SCHEMA}`);

for (const s of sequences) await run(`CREATE SEQUENCE ${low(s.SEQUENCE_NAME)} INCREMENT BY ${s.INCREMENT_BY} START WITH ${Math.max(1, s.LAST_NUMBER)}`);

// 128 random bits as a number, like TO_NUMBER(SYS_GUID(), 'XXX…')
await run(`CREATE FUNCTION gcode_new_user_id() RETURNS numeric LANGUAGE sql VOLATILE AS $$
  SELECT ((('x' || substr(h, 1, 8))::bit(32)::bigint::numeric * 4294967296
         + ('x' || substr(h, 9, 8))::bit(32)::bigint) * 4294967296
         + ('x' || substr(h, 17, 8))::bit(32)::bigint) * 4294967296
         + ('x' || substr(h, 25, 8))::bit(32)::bigint
    FROM (SELECT replace(gen_random_uuid()::text, '-', '') AS h) g
$$`);

for (const t of tables) {
  const defs = columns
    .filter((c) => c.TABLE_NAME === t)
    .map((c) => {
      let def = `  ${low(c.COLUMN_NAME)} ${columnType(c)}`;
      // the one trigger that makes ids: GCODE_USERS_BIU sets user_id from SYS_GUID
      if (t === "GCODE_USERS" && c.COLUMN_NAME === "USER_ID") def += " DEFAULT gcode_new_user_id()";
      else if (c.IDENTITY_COLUMN === "YES") def += " GENERATED BY DEFAULT AS IDENTITY";
      else if (c.DATA_DEFAULT && c.DATA_DEFAULT.trim().toUpperCase() !== "NULL") {
        const d = expr(c.DATA_DEFAULT).replace(/(?:[a-z0-9_]+\.)?([a-z0-9_]+)\.nextval/gi, "nextval('$1')");
        def += c.VIRTUAL_COLUMN === "YES" ? ` GENERATED ALWAYS AS (${d}) STORED` : ` DEFAULT ${d}`;
      }
      if (c.NULLABLE === "N") def += " NOT NULL";
      return def;
    });
  await run(`CREATE TABLE ${low(t)} (\n${defs.join(",\n")}\n)`);
}

const cols = (c) => low(c.COLS).split(",").join(", ");
const mine = constraints.filter((c) => tables.includes(c.TABLE_NAME));
const byName = new Map(mine.map((c) => [c.CONSTRAINT_NAME, c]));
const named = (c) => (c.GENERATED === "GENERATED NAME" ? "" : `CONSTRAINT ${low(c.CONSTRAINT_NAME)} `);
for (const c of mine.filter((c) => c.CONSTRAINT_TYPE === "P" || c.CONSTRAINT_TYPE === "U")) {
  await run(`ALTER TABLE ${low(c.TABLE_NAME)} ADD ${named(c)}${c.CONSTRAINT_TYPE === "P" ? "PRIMARY KEY" : "UNIQUE"} (${cols(c)})`);
}
for (const c of mine.filter((c) => c.CONSTRAINT_TYPE === "C")) {
  if (/^"[A-Z0-9_$#]+" IS NOT NULL$/.test(c.SEARCH_CONDITION_VC)) continue; // already on the column
  await run(`ALTER TABLE ${low(c.TABLE_NAME)} ADD ${named(c)}CHECK (${expr(c.SEARCH_CONDITION_VC)})`);
}

const done = new Set();
for (const i of indexes) {
  if (done.has(i.INDEX_NAME)) continue;
  done.add(i.INDEX_NAME);
  const parts = indexes
    .filter((x) => x.INDEX_NAME === i.INDEX_NAME)
    .map((x) => {
      const e = x.COLUMN_EXPRESSION ? expr(x.COLUMN_EXPRESSION) : low(x.COLUMN_NAME);
      // Oracle stores a descending column as an expression over the column
      const col = /^[a-z0-9_]+$/.test(e) ? e : `(${e})`;
      return x.DESCEND === "DESC" ? `${col} DESC` : col;
    });
  await run(`CREATE ${i.UNIQUENESS === "UNIQUE" ? "UNIQUE " : ""}INDEX ${low(i.INDEX_NAME)} ON ${low(i.TABLE_NAME)} (${parts.join(", ")})`);
}

/* ---------------------------------------------------------------- rows --- */

const kind = (c) => columnType(c).replace(/\(.*/, "");
/** Both sides hand every value over as text in one format, so ids of 39 digits and times are not reinterpreted on the way. */
function oracleText(c) {
  const id = `"${c.COLUMN_NAME}"`;
  const k = kind(c);
  if (k === "timestamptz") return `TO_CHAR(${id} AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.FF6')`;
  if (k === "timestamp") return c.DATA_TYPE === "DATE" ? `TO_CHAR(${id}, 'YYYY-MM-DD HH24:MI:SS')` : `TO_CHAR(${id}, 'YYYY-MM-DD HH24:MI:SS.FF6')`;
  if (["integer", "bigint", "numeric", "double precision"].includes(k)) return `TO_CHAR(${id}, 'TM9', 'NLS_NUMERIC_CHARACTERS=''.,''')`;
  return id;
}
function postgresText(c) {
  const id = low(c.COLUMN_NAME);
  const k = kind(c);
  if (k === "timestamptz") return `to_char(${id} at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS.US')`;
  if (k === "timestamp") return c.DATA_TYPE === "DATE" ? `to_char(${id}, 'YYYY-MM-DD HH24:MI:SS')` : `to_char(${id}, 'YYYY-MM-DD HH24:MI:SS.US')`;
  if (k === "bytea") return id;
  return `${id}::text`;
}
/** "-.50" and "-0.5" are the same number. */
const number = (v) => v.replace(/^(-?)\./, "$10.").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
const canonical = (row, meta) =>
  JSON.stringify(
    row.map((v, i) => {
      if (v === null) return null;
      if (Buffer.isBuffer(v)) return v.toString("base64");
      return ["integer", "bigint", "numeric", "double precision"].includes(kind(meta[i])) ? number(String(v)) : String(v);
    }),
  );

const report = [];
for (const t of tables) {
  const table = low(t);
  const meta = columns.filter((c) => c.TABLE_NAME === t && c.VIRTUAL_COLUMN !== "YES");
  if (NO_DATA.has(table)) {
    report.push(`${table}: skipped on purpose`);
    continue;
  }
  const source = (await ora.execute(`SELECT ${meta.map(oracleText).join(", ")} FROM "${t}"`, {}, { outFormat: oracledb.OUT_FORMAT_ARRAY })).rows;
  try {
    await step(async () => {
    const names = meta.map((c) => low(c.COLUMN_NAME)).join(", ");
    const marks = meta.map((c, i) => (kind(c) === "timestamptz" ? `($${i + 1}::timestamp at time zone 'utc')` : `$${i + 1}`)).join(", ");
    for (const row of source) await db.query(`INSERT INTO ${table} (${names}) VALUES (${marks})`, row);
    const copy = await db.query({ text: `SELECT ${meta.map(postgresText).join(", ")} FROM ${table}`, rowMode: "array" });
    const a = source.map((r) => canonical(r, meta)).sort();
    const b = copy.rows.map((r) => canonical(r, meta)).sort();
    const different = a.filter((v, i) => v !== b[i]).length;
    if (a.length !== b.length || different) problems.push(`${table}: ${a.length} rows in Oracle, ${b.length} in Postgres, ${different} differ`);
    else report.push(`${table}: ${a.length}`);
    });
  } catch (err) {
    problems.push(`${table}: ${err.message}`);
  }
}

// After the comparison: uploaded files are served by the app here (src/app/api/files), not by ORDS
for (const column of ["profile_photo_url", "banner_image_url"]) {
  await db.query(`UPDATE gcode_users SET ${column} = regexp_replace(${column}, '^https?://.*/v1/profiles/files/', '/advisory/api/files/')`);
}

// identity counters carry on after the copied ids
for (const c of columns.filter((c) => c.IDENTITY_COLUMN === "YES" && tables.includes(c.TABLE_NAME) && c.TABLE_NAME !== "GCODE_USERS")) {
  const table = low(c.TABLE_NAME);
  const col = low(c.COLUMN_NAME);
  try {
    await step(() => db.query(`SELECT setval(pg_get_serial_sequence($1, $2), COALESCE((SELECT max(${col}) FROM ${table}), 0) + 1, false)`, [`${SCHEMA}.${table}`, col]));
  } catch (err) {
    problems.push(`identity of ${table}: ${err.message}`);
  }
}
// foreign keys last, so load order does not matter; Postgres checks the copied rows as it adds them
for (const c of mine.filter((c) => c.CONSTRAINT_TYPE === "R")) {
  const target = byName.get(c.R_CONSTRAINT_NAME);
  if (!target) {
    // e.g. a payment order's event lives in the Events module
    report.push(`left out: foreign key ${low(c.CONSTRAINT_NAME)} on ${low(c.TABLE_NAME)}, it points outside Advisory`);
    continue;
  }
  const onDelete = c.DELETE_RULE === "NO ACTION" ? "" : ` ON DELETE ${c.DELETE_RULE}`;
  await run(`ALTER TABLE ${low(c.TABLE_NAME)} ADD ${named(c)}FOREIGN KEY (${cols(c)}) REFERENCES ${low(target.TABLE_NAME)} (${cols(target)})${onDelete}`);
}

// GCODE_LEDGER_APPEND_ONLY: added after the rows are in
await run(`CREATE FUNCTION gcode_ledger_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'GCODE_LEDGER is append-only';
END
$$`);
await run("CREATE TRIGGER gcode_ledger_append_only BEFORE UPDATE OR DELETE ON gcode_ledger FOR EACH STATEMENT EXECUTE FUNCTION gcode_ledger_append_only()");

// the settings kept in the secrets table that are not secrets (server keys come from the environment on Postgres)
for (const r of (await ora.execute("SELECT secret_name, secret_value FROM gcode_app_secrets WHERE secret_name IN ('PAYMENTS_ENABLED', 'PROFILE_PHOTO_BASE_URL', 'PAYMENT_GATEWAY', 'MEETING_PROVIDER', 'SITE_URL')")).rows) {
  await db.query("INSERT INTO gcode_app_secrets (secret_name, secret_value) VALUES ($1, $2)", r);
}
try {
  await step(() => db.query(readFileSync(new URL("../../docs/sql/postgres/functions.sql", import.meta.url), "utf8")));
} catch (err) {
  problems.push(`functions.sql: ${err.message}`);
}

if (ddlPath) {
  mkdirSync(path.dirname(ddlPath), { recursive: true });
  writeFileSync(ddlPath, `-- Generated by scripts/postgres/from-oracle.mjs. Tables only: views and PL/SQL logic are ported separately.\n-- Run inside the target schema (SET search_path).\n\n${ddl.join("\n\n")}\n`);
}

await db.query(problems.length ? "ROLLBACK" : "COMMIT");

console.log(report.join("\n"));
console.log(`\n${tables.length} tables, ${done.size} indexes, ${mine.filter((c) => c.CONSTRAINT_TYPE === "R" && byName.has(c.R_CONSTRAINT_NAME)).length} foreign keys`);
console.log(problems.length ? `\nNothing was written.\n\n${problems.length} PROBLEMS:\n- ${problems.join("\n- ")}` : "\nNo problems.");
await ora.close();
await db.end();
process.exitCode = problems.length ? 1 : 0;
