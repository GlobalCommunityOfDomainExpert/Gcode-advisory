import "server-only";
import type { NextRequest } from "next/server";
import { AppError } from "@/server/http/errors";
import type { SessionUser } from "@/server/auth/session";
import { checkOrigin } from "@/lib/server/guard";
import { ROLE_BY_NAME } from "@/lib/profile/types";

// The two checks every old /api/booking, /api/payments and /api/payout route made before anything else, kept for the
// /api/v1 routes of the same domains.

/** requireProfile(): signed in (route() did that) and with a profile role. Returns the caller's id. */
export function member(user: SessionUser): string {
  if (!ROLE_BY_NAME[user.role]) throw AppError.forbidden("Finish choosing who you are first.");
  return user.userId;
}

/** checkOrigin(): a write must come from a page Advisory serves (Origin and Sec-Fetch-Site), which closes CSRF. */
export function sameOrigin(req: NextRequest): void {
  if (checkOrigin(req)) throw AppError.forbidden("Request blocked.");
}
