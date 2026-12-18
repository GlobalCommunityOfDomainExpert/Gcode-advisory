import "server-only";
import { AppError } from "@/server/http/errors";
import { ServiceError } from "@/server/http/service-error";
import { userExists } from "@/server/auth/user-exists";
import { isPostgres } from "@/server/db/dialect";
import { transaction, type TransactionHandle } from "@/server/db/transaction";
import { runDirect } from "@/server/db/direct";
import type { BackendResult } from "@/lib/server/backend";

// The one place the booking, payment and payout services reach the database. Both drivers answer the same call:
//   - Postgres: the TypeScript ports (src/server/modules/booking, modules/payout), one transaction per call, exactly as
//     src/server/http/booking.routes.ts runs them for backend();
//   - Oracle: the PL/SQL block for the same method and path (gcode_booking_api etc., src/server/db/routes.ts).
// Both come back as { ok, data } / { ok: false, status, message }, the shape backend() always had, so money code that
// was written against backend() keeps its logic; toAppError() turns a refusal into the /api/v1 error envelope.

export type DbResult<T> = BackendResult<T>;
export type Failed = Extract<DbResult<unknown>, { ok: false }>;

/** The PL/SQL call for Oracle: method, backend path (with any query string) and JSON body, as backend() sent them. */
export interface PlsqlCall {
  method: "GET" | "POST" | "PUT";
  path: string;
  body?: unknown;
  /** PAYMENT_SERVER_KEY for the calls the database only takes from this server (saving a payout account). */
  serverKey?: string;
}

/** Huge integer ids (Oracle USER_ID is ~36 digits) are quoted before JSON.parse so no digit is lost, as backend() does. */
const BIG_ID_FIELDS = /("(?:user_id|sub)"\s*:\s*)(\d{15,})/g;

async function onPostgres<T>(userId: string, run: (tx: TransactionHandle) => Promise<unknown>): Promise<DbResult<T>> {
  try {
    if (!(userId && (await userExists(userId)))) return { ok: false, status: 401, message: "Unauthorized" };
    const data = await transaction((tx) => run(tx));
    // the same JSON the backend() path produced (dates as strings, undefined dropped)
    return { ok: true, data: JSON.parse(JSON.stringify(data ?? null)) as T };
  } catch (err) {
    if (err instanceof ServiceError) return { ok: false, status: err.status, message: err.message };
    console.error("[booking:pg]", (err as Error).message?.split("\n")[0]);
    return { ok: false, status: 500, message: "Unexpected error" };
  }
}

async function onOracle<T>(userId: string, call: PlsqlCall): Promise<DbResult<T>> {
  let status: number;
  let text: string;
  try {
    const { getDatabase } = await import("@/infrastructure/database");
    const res = await runDirect(getDatabase, {
      method: call.method,
      path: call.path,
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
      userId,
      serverKey: call.serverKey,
    });
    if (!res) console.error("[booking:plsql] no handler for", call.method, call.path.split("?")[0]);
    status = res?.status ?? 502;
    text = res?.text ?? "";
  } catch (err) {
    // config missing or the database unreachable: named in the log, never in the response
    console.error("[booking:plsql]", call.method, call.path.split("?")[0], (err as { code?: string }).code ?? "", (err as Error).message);
    return { ok: false, status: 502, message: "backend unreachable" };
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

/**
 * Runs one booking call as `userId`. `pg` is the TypeScript port (Postgres), `plsql` the same call's PL/SQL route (Oracle).
 * Never throws for a refusal: the result carries the status and the backend's words.
 */
export function runAsUser<T>(userId: string, pg: (tx: TransactionHandle) => Promise<unknown>, plsql: PlsqlCall): Promise<DbResult<T>> {
  return isPostgres() ? onPostgres<T>(userId, pg) : onOracle<T>(userId, plsql);
}

const CODES: Record<number, "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT"> = {
  400: "BAD_REQUEST",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
};

/**
 * A refused call as an /api/v1 error, with the rules relayError() used: the booking backend words its 400, 403, 404 and 409
 * answers for people, so those pass through; 401 asks to sign in again; anything else (outage, bug) is a plain Error, which
 * route() logs and answers with one generic message.
 */
export function toAppError(res: Failed): Error {
  if (res.status === 401) return new AppError("UNAUTHENTICATED", "Please sign in again.");
  const code = CODES[res.status];
  // a bare status comes back as "HTTP 404": not a message anyone should read
  if (code) return new AppError(code, /^HTTP \d+$/.test(res.message) ? "We couldn’t find that." : res.message);
  return new Error(`booking backend answered ${res.status}: ${res.message}`);
}

/** The data, or the refusal thrown as an AppError. */
export function unwrap<T>(res: DbResult<T>): T {
  if (res.ok) return res.data;
  throw toAppError(res);
}
