import type { Queryable, CallParams } from "../../infrastructure/database/types";
import { DB_ROUTES, type DbRoute, type ErrorMap } from "./routes";

/**
 * Runs an ORDS handler's PL/SQL straight against the database, so the app does not need ORDS in between.
 *
 * Same behaviour as the handler, except for where the caller comes from: Next has already verified the session token with
 * AUTH_SECRET (like Gcode-Events and gcode.in) and passes the user id, so AUTH_PKG's own key is never involved. The block
 * still checks that the user exists, as gcode_profile_api.resolve_user did. Then one package call runs, the transaction
 * commits, and an error turns into the same status and message the handler produced from SQLCODE. What ORDS itself did
 * (HTTP routing, binding the URL and query to :names, the OWA response) is done here in plain code.
 */

export interface DirectRequest {
  method: string;
  /** Path under the ORDS base, optionally with a query string, e.g. `/bookings/12/cancel` or `/directory/experts?term=a`. */
  path: string;
  body?: string;
  /** The caller, from a session token already verified in Next. Required by routes that act as a user. */
  userId?: string;
  serverKey?: string;
}

export interface DirectResponse {
  status: number;
  /** JSON text, exactly as the package wrote it (or the `{"error":…}` envelope). */
  text: string;
}

interface Compiled {
  route: DbRoute;
  segments: string[];
  score: number;
  binds: string[];
}

/** `:name` placeholders in PL/SQL, ignoring string literals ('{"ok":true}' holds a colon that is not a bind). */
export function bindNames(plsql: string): string[] {
  const code = plsql.replace(/'(?:[^']|'')*'/g, "''");
  return [...new Set([...code.matchAll(/:([a-zA-Z_][a-zA-Z0-9_]*)/g)].map((m) => m[1]))];
}

const compiled: Compiled[] = DB_ROUTES.map((route) => {
  const segments = route.path.split("/").filter(Boolean);
  // more literal segments first, so `/bookings/me` wins over `/bookings/:id`
  const score = segments.reduce((n, s) => n + (s.startsWith(":") ? 0 : 1), 0);
  return { route, segments, score, binds: bindNames(route.body) };
}).sort((a, b) => b.score - a.score);

export function findRoute(method: string, pathname: string): { c: Compiled; params: Record<string, string> } | null {
  const parts = pathname.split("/").filter(Boolean);
  for (const c of compiled) {
    if (c.route.method !== method || c.segments.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < parts.length; i++) {
      const want = c.segments[i];
      if (want.startsWith(":")) params[want.slice(1)] = decodeURIComponent(parts[i]);
      else if (want !== parts[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { c, params };
  }
  return null;
}

/** True when a handler for this call exists here; anything else (sign-in and the other AUTH_PKG calls) still goes through ORDS. */
export function hasDirectRoute(method: string, path: string): boolean {
  return findRoute(method, path.split("?")[0]) !== null;
}

/** resolve_user without the token check (done in Next): the user must still exist. */
const USER_CHECK = `  v_uid := TO_NUMBER(:p_uid);
  SELECT COUNT(*) INTO v_n FROM gcode_users WHERE user_id = v_uid;
  IF v_n = 0 THEN
    RAISE_APPLICATION_ERROR(-20001, 'Unauthorized');
  END IF;
`;

function wrap(route: DbRoute): string {
  return `DECLARE
  v_uid NUMBER;
  v_out CLOB;
  v_msg VARCHAR2(400);
  v_n   NUMBER;
BEGIN
${route.auth === "user" ? USER_CHECK : ""}  ${route.body}
  :p_out := v_out;
  COMMIT;
END;`;
}

const errorBody = (message: string) => JSON.stringify({ error: message });

/** The handler's own SQLCODE → status/message block, one per ORDS error style. */
export function mapError(map: ErrorMap, code: number | undefined, message: string): { status: number; message: string } {
  const text = message.split("\n")[0].replace(/^ORA-\d+:\s*/, "").trim();
  const c = code === undefined ? undefined : -Math.abs(code);
  if (map === "guest") return c === -20101 ? { status: 404, message: "Expert not found" } : { status: 500, message: "Unexpected error" };
  if (c !== undefined && c <= -40000 && c >= -40999) return { status: 400, message: "The request body is not valid JSON" };
  if (map === "profile") {
    const status = ({ [-20001]: 401, [-20002]: 404, [-20003]: 400, [-20004]: 409, [-20005]: 403 } as Record<number, number>)[c ?? 0];
    return status ? { status, message: text } : { status: 500, message: "Unexpected error" };
  }
  const status = ({ [-20001]: 401, [-20101]: 404, [-20102]: 400, [-20103]: 409, [-20104]: 409, [-20105]: 403, [-20106]: 409 } as Record<number, number>)[c ?? 0];
  return status ? { status, message: text } : { status: 500, message: "Unexpected error" };
}

/**
 * Handles the call, or returns null when this path is not one of the handlers ported here.
 * `db` hands out a connection source; nothing is imported here that would pull in the driver.
 */
export async function runDirect(db: () => Promise<Queryable>, req: DirectRequest): Promise<DirectResponse | null> {
  const [pathname, query = ""] = req.path.split("?");
  const found = findRoute(req.method, pathname);
  if (!found) return null;
  const { c, params } = found;

  const q = Object.fromEntries(new URLSearchParams(query));
  // no verified user: the handler would have answered 401 from resolve_user, so do that without a round trip
  if (c.route.auth === "user" && !(req.userId && /^\d{1,40}$/.test(req.userId))) return { status: 401, text: errorBody("Unauthorized") };

  const values: Record<string, string | null> = { ...q, ...params, body_text: req.body ?? null, p_server_key: req.serverKey ?? null };

  const binds: CallParams = { p_out: { out: "clob" } };
  for (const name of c.binds) {
    if (name === "status_code") binds[name] = { out: "number" };
    else binds[name] = values[name] ?? null;
  }
  if (c.route.auth === "user") binds.p_uid = req.userId ?? null;

  try {
    const out = await (await db()).call<{ p_out: string | null; status_code?: number | null }>(wrap(c.route), binds);
    return { status: out.status_code ?? 200, text: out.p_out ?? "" };
  } catch (err) {
    const cause = (err as { cause?: { errorNum?: number } }).cause;
    const m = mapError(c.route.errors, cause?.errorNum, (err as Error).message ?? "");
    // the caller only sees "Unexpected error": say why in the server log (first line of the database message, no binds)
    if (m.status >= 500) console.error("[db:direct]", req.method, c.route.path, (err as Error).message?.split("\n")[0]);
    return { status: m.status, text: errorBody(m.message) };
  }
}
