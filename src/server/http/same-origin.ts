import "server-only";
import { isAllowedOrigin } from "../../lib/server/env";
import { AppError } from "./errors";

/**
 * Same-origin only, as the old routes' checkOrigin(): the Origin header must be a site Advisory is served on, and Sec-Fetch-Site,
 * which the browser sets and pages can't change, must not say cross-site. With SameSite=Lax cookies this closes CSRF.
 * Gcode-Events' route() has no equivalent; this is for the routes that had the check before they moved to /api/v1.
 */
export function requireSameOrigin(req: Request): void {
  const fetchSite = req.headers.get("sec-fetch-site");
  if (!isAllowedOrigin(req.headers.get("origin")) || (fetchSite && fetchSite !== "same-origin")) {
    throw AppError.forbidden("Request blocked.");
  }
}
