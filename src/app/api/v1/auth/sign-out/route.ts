import { route } from "@/server/http/handler";
import { noContent } from "@/server/http/responses";
import { requireSameOrigin } from "@/server/http/same-origin";
import { clearSession } from "@/lib/server/session";

// POST /api/v1/auth/sign-out → 204. Always succeeds, signed in or not.
// Unlike Gcode-Events this keeps the old route's same-origin check, and expires the shared cookie with the attributes it was set
// with (Secure in production): the shared package's endSession() deletes it without them, which browsers ignore for a Secure cookie.
export const POST = route({ auth: "public" }, async ({ req }) => {
  requireSameOrigin(req);
  await clearSession();
  return noContent();
});
