// npm run local:dev — the app on the local database, plus a stand-in for gcode.in's sign-in. LOCAL ONLY.
// Variables set here win over .env.local, so the shared database, storage and payment keys are not used.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { SignJWT } from "jose";
import pg from "pg";
import { APP_URL, DATABASE_URL, LOGIN_PORT } from "./env.mjs";

const secret = /^AUTH_SECRET=(.*)$/m.exec(readFileSync(".env.local", "utf8"))?.[1].trim().replace(/^["']|["']$/g, "");
if (!secret) throw new Error("AUTH_SECRET is missing from .env.local");

async function users() {
  const db = new pg.Client({ connectionString: DATABASE_URL });
  await db.connect();
  try {
    return (
      await db.query(
        `SELECT r.role_name AS role, u.user_id::text AS id, u.full_name AS name, u.email, coalesce(p.published, 'N') AS published
           FROM gcode_users u JOIN gcode_roles r ON r.role_id = u.role_id LEFT JOIN gcode_profiles p ON p.user_id = u.user_id
          ORDER BY 1, 5 DESC, 3 LIMIT 200`,
      )
    ).rows;
  } finally {
    await db.end();
  }
}

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const safePath = (p) => (p && p.startsWith("/advisory") && !p.startsWith("//") ? p : "/advisory/dashboard");

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    const list = await users();
    if (url.pathname === "/as") {
      const u = list.find((x) => x.id === url.searchParams.get("id"));
      if (!u) return res.writeHead(404).end("No such user");
      const token = await new SignJWT({ role: u.role, name: u.name, full_name: u.name, email: u.email })
        .setProtectedHeader({ alg: "HS256", typ: "JWT" })
        .setIssuer("GCODE").setAudience("GCODE_FRONTEND").setSubject(u.id).setIssuedAt().setExpirationTime("7d")
        .sign(new TextEncoder().encode(secret));
      res.writeHead(302, {
        "Set-Cookie": `gcode_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`,
        Location: APP_URL + safePath(url.searchParams.get("redirect")),
      });
      return res.end();
    }
    const redirect = encodeURIComponent(url.searchParams.get("redirect") ?? "");
    const rows = list
      .map((u) => `<li><a href="/as?id=${u.id}&redirect=${redirect}">${escape(u.role)}: ${escape(u.name)}</a>${u.published === "Y" ? " (published)" : ""}</li>`)
      .join("");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(`<h1>Local test sign-in</h1><ul>${rows}</ul>`);
  } catch (err) {
    console.error(err.message);
    res.writeHead(500).end("Failed: has npm run local:setup been run?");
  }
}).listen(LOGIN_PORT, "127.0.0.1", () => console.log(`Sign in at http://localhost:${LOGIN_PORT}`));

const off = ["STORAGE_DRIVER", "STORAGE_ENDPOINT", "STORAGE_PUBLIC_URL", "STORAGE_REGION", "STORAGE_PROFILE_BUCKET", "OCI_PROFILE_BUCKET_NAME",
  "CASHFREE_APP_ID", "CASHFREE_SECRET_KEY", "CASHFREE_PAYOUT_CLIENT_ID", "CASHFREE_PAYOUT_CLIENT_SECRET", "VIDEOSDK_API_KEY", "VIDEOSDK_API_SECRET",
  "APEX_MAIL_DB_USER", "APEX_MAIL_DB_PASSWORD", "APEX_MAIL_DB_CONNECT_STRING", "DB_USER", "DB_PASSWORD", "DB_CONNECT_STRING"];
const next = spawn("npx", ["next", "dev", "-p", new URL(APP_URL).port], {
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    ...Object.fromEntries(off.map((k) => [k, ""])),
    DB_DRIVER: "postgres",
    DATABASE_URL,
    PG_SCHEMA: "public",
    DB_SSL: "false",
    SHARED_AUTH_URL: `http://localhost:${LOGIN_PORT}`,
    NEXT_PUBLIC_SITE_URL: APP_URL,
  },
});
next.on("exit", (code) => process.exit(code ?? 0));
