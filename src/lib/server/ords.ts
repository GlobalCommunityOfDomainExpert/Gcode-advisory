import { authSecret, directDb, ordsBaseUrl } from "./env";
import { hasDirectRoute, runDirect } from "../../server/db/direct";
import { verifyToken } from "../../server/auth/token";

export type OrdsResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

interface OrdsOptions {
  /** Defaults to POST when there is a body, GET otherwise. */
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  /** Body fields that must go out as JSON numbers (ids too large for a JS number are carried as strings). */
  numericFields?: string[];
  token?: string;
  /** Extra request headers (for example the server key on the room report). */
  headers?: Record<string, string>;
}

/**
 * Fields the backend returns as huge integers (USER_ID comes from sys_guid, ~36 digits). Quoted before parsing so
 * they keep every digit instead of being rounded by JSON.parse.
 */
const BIG_ID_FIELDS = /("(?:user_id|sub)"\s*:\s*)(\d{15,})/g;

/**
 * Calls ORDS from the server. ORDS answers 200 with `{ "error": ... }` for some failures, so both are checked.
 * `message` is for matching and logs; routes decide what the user is allowed to read.
 */
export async function ords<T>(path: string, { method, body, numericFields = [], token, headers }: OrdsOptions = {}): Promise<OrdsResult<T>> {
  let payload = body === undefined ? undefined : JSON.stringify(body);
  for (const field of numericFields) {
    payload = payload?.replace(new RegExp(`("${field}"\\s*:\\s*)"(\\d{1,40})"`), "$1$2");
  }

  let status: number;
  let text: string;
  const verb = method ?? (body === undefined ? "GET" : "POST");

  if (directDb() && hasDirectRoute(verb, path)) {
    // same handler PL/SQL, run through node-oracledb instead of ORDS (src/server/db). The token is verified here with
    // AUTH_SECRET, as Gcode-Events and gcode.in do, and only the user id goes to the database: AUTH_PKG's key is not used.
    try {
      const user = token ? await verifyToken(token, new TextEncoder().encode(authSecret())) : null;
      const { getDatabase } = await import("../../infrastructure/database");
      const res = await runDirect(getDatabase, { method: verb, path, body: payload, userId: user?.userId, serverKey: headers?.["X-Server-Key"] });
      status = res?.status ?? 502;
      text = res?.text ?? "";
    } catch (err) {
      // config missing (CONFIG_INVALID), wallet or network (CONNECTION_FAILED): name it in the logs, never in the response
      console.error("[ords:direct]", verb, path.split("?")[0], (err as { code?: string }).code ?? "", (err as Error).message);
      return { ok: false, status: 502, message: "backend unreachable" };
    }
  } else {
    let res: Response;
    try {
      res = await fetch(`${ordsBaseUrl()}${path}`, {
        method: verb,
        headers: {
          Accept: "application/json",
          ...(payload ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        body: payload,
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      return { ok: false, status: 502, message: "backend unreachable" };
    }
    status = res.status;
    text = await res.text();
  }

  let data: unknown = null;
  try {
    data = JSON.parse(text.replace(BIG_ID_FIELDS, '$1"$2"'));
  } catch {
    /* not JSON */
  }

  const err = data && typeof data === "object" ? (data as { error?: string; message?: string; cause?: string }) : null;
  if (status < 200 || status > 299 || (err && "error" in err)) {
    const ora = err?.cause?.match(/ORA-\d+:\s*([^\n]+)/)?.[1];
    const message = (err?.error ?? ora ?? err?.message ?? `HTTP ${status}`).replace(/^ORA-\d+:\s*/, "");
    return { ok: false, status, message };
  }
  return { ok: true, data: data as T };
}
