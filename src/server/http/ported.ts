import { USER_ID } from "../../lib/user-id";
import { userExists } from "../auth/user-exists";
import { isPostgres } from "../db/dialect";
import { transaction } from "../db/transaction";
import { parseJson } from "../modules/booking/core";
import { parseDirectoryParams } from "../modules/directory/directory.schemas";
import { directoryService } from "../modules/directory/directory.service";
import { parseDay } from "../modules/slots/slots.schemas";
import { slotsService } from "../modules/slots/slots.service";
import { bad, isObject, type Body } from "../modules/profile/profile.input";
import { profileService } from "../modules/profile/profile.service";
import { BOOKING_ROUTES } from "./booking.routes";
import { ServiceError } from "./service-error";

// Handlers that are now TypeScript. backend() tries these first, so callers keep the same paths and JSON;
// anything not listed here still runs its PL/SQL block (src/server/db).

interface Ported {
  pattern: RegExp;
  /** `guest` routes need no sign-in and never say more than "not found". */
  auth: "user" | "none" | "guest";
  run: (id: string, q: URLSearchParams) => Promise<unknown>;
}

interface Profile {
  method: "GET" | "PUT" | "POST" | "DELETE";
  pattern: RegExp;
  run: (userId: string, param: string, q: URLSearchParams, body: () => Body) => Promise<unknown>;
}

// Postgres only: on Oracle these still run GCODE_PROFILE_API (src/server/db). All need a signed-in user.
const PROFILE: Profile[] = [
  { method: "GET", pattern: /^\/profiles\/me$/, run: (u) => profileService.me(u) },
  { method: "PUT", pattern: /^\/profiles\/me\/files\/([a-z]+)$/, run: (u, kind, _, body) => profileService.saveFile(u, kind, body()) },
  { method: "POST", pattern: /^\/profiles\/me\/publish$/, run: (u) => profileService.publish(u, true) },
  { method: "DELETE", pattern: /^\/profiles\/me\/publish$/, run: (u) => profileService.publish(u, false) },
  { method: "PUT", pattern: /^\/profiles\/me\/([a-z]+)$/, run: (u, section, _, body) => profileService.save(u, section, body()) },
  { method: "GET", pattern: /^\/profiles\/account$/, run: (u) => profileService.account(u) },
  { method: "DELETE", pattern: /^\/profiles\/account\/deactivate$/, run: (u) => profileService.setActive(u, true) },
  { method: "POST", pattern: /^\/profiles\/account\/deactivate$/, run: (u) => profileService.setActive(u, false) },
  { method: "GET", pattern: /^\/profiles\/skills$/, run: (_, __, q) => profileService.skills(q.get("term")) },
];

function parseBody(payload: string | undefined): Body {
  let value: unknown;
  try {
    value = JSON.parse(payload ?? "");
  } catch {
    throw bad("Body must be a JSON object");
  }
  if (!isObject(value)) throw bad("Body must be a JSON object");
  return value;
}

async function runProfile(method: string, pathname: string, query: string, userId: string | undefined, payload: string | undefined) {
  for (const route of PROFILE) {
    const match = route.method === method ? route.pattern.exec(pathname) : null;
    if (!match) continue;
    try {
      if (!(userId && (await userExists(userId)))) return answer(401, { error: "Unauthorized" });
      return answer(200, await route.run(userId, match[1] ?? "", new URLSearchParams(query), () => parseBody(payload)));
    } catch (err) {
      if (err instanceof ServiceError) return answer(err.status, { error: err.message });
      console.error("[db:ported]", method, route.pattern.source, (err as Error).message?.split("\n")[0]);
      return answer(500, { error: "Unexpected error" });
    }
  }
  return null;
}

/** Booking, money and payout calls (Postgres only; on Oracle they are still PL/SQL). One transaction each. */
async function runBooking(method: string, pathname: string, query: string, userId: string | undefined, payload: string | undefined, serverKey: string | undefined) {
  for (const route of BOOKING_ROUTES) {
    const match = route.method === method ? route.pattern.exec(pathname) : null;
    if (!match) continue;
    try {
      if (route.auth === "user" && !(userId && (await userExists(userId)))) return answer(401, { error: "Unauthorized" });
      const call = {
        userId: userId ?? "",
        param: decodeURIComponent(match[1] ?? ""),
        query: new URLSearchParams(query),
        payload,
        body: () => parseJson(payload),
        serverKey,
      };
      return answer(route.status ?? 200, await transaction((tx) => route.run(tx, call)));
    } catch (err) {
      if (err instanceof ServiceError) return answer(err.status, { error: err.message });
      console.error("[db:ported]", method, route.pattern.source, (err as Error).message?.split("\n")[0]);
      return answer(500, { error: "Unexpected error" });
    }
  }
  return null;
}

// only GETs so far; the first match wins, so fixed paths come before ones with a parameter
const GET: Ported[] = [
  { pattern: /^\/directory\/experts$/, auth: "user", run: (_, q) => directoryService.search(parseDirectoryParams(q)) },
  { pattern: new RegExp(`^/directory/experts/(${USER_ID})$`), auth: "user", run: (id) => directoryService.expert(id) },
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
export async function runPorted(method: string, path: string, userId: string | undefined, payload?: string, serverKey?: string): Promise<{ status: number; text: string } | null> {
  const [raw, query = ""] = path.split("?");
  // as the PL/SQL router did, so "/bookings/" is "/bookings"
  const pathname = raw.replace(/(?<=.)\/+$/, "");
  if (isPostgres()) {
    const done =
      (await runProfile(method, pathname, query, userId, payload)) ?? (await runBooking(method, pathname, query, userId, payload, serverKey));
    if (done) return done;
  }
  if (method !== "GET") return null;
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
