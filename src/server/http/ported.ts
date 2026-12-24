import { userExists } from "../auth/user-exists";
import { isPostgres } from "../db/dialect";
import { transaction } from "../db/transaction";
import { parseJson } from "../modules/booking/core";
import { BOOKING_ROUTES } from "./booking.routes";
import { ServiceError } from "./service-error";

// Handlers that are TypeScript on Postgres. backend() tries these first, so callers keep the same paths and JSON;
// anything not listed in booking.routes.ts runs its PL/SQL block (src/server/db). Only what backend() is still asked for
// is here: the browser-facing calls moved to /api/v1.

const answer = (status: number, body: unknown) => ({ status, text: JSON.stringify(body) });

/** Reviews and the server's payment and payout reports (Postgres only; on Oracle they are still PL/SQL). One transaction each. */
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

/** Null when this call has not been ported. */
export async function runPorted(method: string, path: string, userId: string | undefined, payload?: string, serverKey?: string): Promise<{ status: number; text: string } | null> {
  const [raw, query = ""] = path.split("?");
  // as the PL/SQL router did, so "/bookings/" is "/bookings"
  const pathname = raw.replace(/(?<=.)\/+$/, "");
  return isPostgres() ? runBooking(method, pathname, query, userId, payload, serverKey) : null;
}
