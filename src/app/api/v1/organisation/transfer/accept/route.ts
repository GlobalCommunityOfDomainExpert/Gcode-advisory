import { z } from "zod";
import { route } from "@/server/http/handler";
import { requireSameOrigin } from "@/server/http/same-origin";
import { organisationService } from "@/server/modules/organisation/organisation.service";

// POST /api/v1/organisation/transfer/accept { from } → { data: { accepted: true } } (signed in, the invited email)
export const POST = route({ body: z.object({ from: z.string().uuid() }) }, async ({ req, user, body }) => {
  requireSameOrigin(req);
  return organisationService.accept(user.userId, body.from);
});
