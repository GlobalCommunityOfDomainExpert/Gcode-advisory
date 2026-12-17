import { userExists } from "../auth/user-exists";
import { parseDirectoryParams } from "../modules/directory/directory.schemas";
import { directoryService } from "../modules/directory/directory.service";
import { parseDay } from "../modules/slots/slots.schemas";
import { slotsService } from "../modules/slots/slots.service";
import { ServiceError } from "./service-error";

// Handlers that are now TypeScript. backend() tries these first, so callers keep the same paths and JSON;
// anything not listed here still runs its PL/SQL block (src/server/db).

interface Ported {
  pattern: RegExp;
  /** `guest` routes need no sign-in and never say more than "not found". */
  auth: "user" | "none" | "guest";
  run: (id: string, q: URLSearchParams) => Promise<unknown>;
}

// only GETs so far; the first match wins, so fixed paths come before ones with a parameter
const GET: Ported[] = [
  { pattern: /^\/directory\/experts$/, auth: "user", run: (_, q) => directoryService.search(parseDirectoryParams(q)) },
  { pattern: /^\/directory\/experts\/([0-9]{1,40})$/, auth: "user", run: (id) => directoryService.expert(id) },
  { pattern: /^\/directory\/filters$/, auth: "user", run: () => directoryService.filters() },
  { pattern: /^\/directory\/guest$/, auth: "guest", run: (_, q) => directoryService.guestSearch(parseDirectoryParams(q, true)) },
  { pattern: /^\/directory\/guest-filters$/, auth: "guest", run: () => directoryService.filters() },
  { pattern: /^\/directory\/guest-ref\/([^/]+)$/, auth: "user", run: (ref) => directoryService.refSlug(ref) },
  { pattern: /^\/directory\/guest\/([^/]+)$/, auth: "guest", run: (ref) => directoryService.guestProfile(ref) },
  { pattern: /^\/directory\/public\/([a-zA-Z0-9-]{1,60})$/, auth: "none", run: (slug) => directoryService.publicProfile(slug) },
  { pattern: /^\/services\/([0-9]{1,40})\/slots$/, auth: "user", run: (id, q) => slotsService.slots(id, parseDay(q.get("on_day"))) },
  {
    pattern: /^\/services\/([0-9]{1,40})\/days$/,
    auth: "user",
    run: (id, q) => {
      const span = q.get("span_days");
      return slotsService.days(id, parseDay(q.get("from_day")), span && /^[0-9]{1,2}$/.test(span) ? Number(span) : 31);
    },
  },
  { pattern: /^\/services\/([0-9]{1,40})\/next$/, auth: "user", run: (id, q) => slotsService.nextAvailable(id, parseDay(q.get("from_day"))) },
];

const answer = (status: number, body: unknown) => ({ status, text: JSON.stringify(body) });

/** Null when this call has not been ported. */
export async function runPorted(method: string, path: string, userId: string | undefined): Promise<{ status: number; text: string } | null> {
  if (method !== "GET") return null;
  const [pathname, query = ""] = path.split("?");
  for (const route of GET) {
    const match = route.pattern.exec(pathname);
    if (!match) continue;
    try {
      if (route.auth === "user" && !(userId && (await userExists(userId)))) return answer(401, { error: "Unauthorized" });
      return answer(200, await route.run(decodeURIComponent(match[1] ?? ""), new URLSearchParams(query)));
    } catch (err) {
      if (err instanceof ServiceError && (route.auth !== "guest" || err.status === 404)) return answer(err.status, { error: err.message });
      console.error("[db:ported]", method, route.pattern.source, (err as Error).message?.split("\n")[0]);
      return answer(500, { error: "Unexpected error" });
    }
  }
  return null;
}
