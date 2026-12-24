import "server-only";
import { toAppError } from "@/server/http/errors";

export type Attempt<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

/**
 * For server components that call a service directly: the result, or the status and message the /api/v1 route would have
 * answered with, so the page can tell "not found" from "try again". Unexpected errors are logged here, as route() does.
 */
export async function attempt<T>(run: () => Promise<T>, label = "page"): Promise<Attempt<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (err) {
    const e = toAppError(err);
    if (e.status >= 500) console.error(`[${label}]`, err);
    return { ok: false, status: e.status, message: e.message };
  }
}
