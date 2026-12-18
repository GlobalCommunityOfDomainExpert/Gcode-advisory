import "server-only";
import { createDatabaseClient, loadOracleConfig, type DatabaseClient } from "@globalcommunityofdomainexpert/db";

// The old mailer: APEX_MAIL in Oracle, through GCODE_MAIL_API.send (from no-reply@gcode.in). It stays in Oracle whatever
// DB_DRIVER says, so it has its own small pool from APEX_MAIL_DB_*, each falling back to DB_*. This is the "apex" driver of
// @globalcommunityofdomainexpert/email; switch to that package once this app can install it.

const env = (name: string) => process.env[`APEX_MAIL_DB_${name}`] || process.env[`DB_${name}`];

export const mailerOn = () => !!(env("USER") && env("PASSWORD") && env("CONNECT_STRING"));

const globalForMail = globalThis as unknown as { __advisoryMailDb?: Promise<DatabaseClient> };

function database(): Promise<DatabaseClient> {
  globalForMail.__advisoryMailDb ??= createDatabaseClient(loadOracleConfig("APEX_MAIL_DB", "DB", { min: 0, max: 1 })).catch((err: unknown) => {
    globalForMail.__advisoryMailDb = undefined;
    throw err;
  });
  return globalForMail.__advisoryMailDb;
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function sendMail(to: string, subject: string, paragraphs: string[]): Promise<void> {
  const db = await database();
  await db.call("BEGIN gcode_mail_api.send(:to, :subject, :text, :html); END;", {
    to,
    subject,
    text: paragraphs.join("\n\n"),
    html: paragraphs.map((p) => `<p>${escape(p)}</p>`).join(""),
  });
}
