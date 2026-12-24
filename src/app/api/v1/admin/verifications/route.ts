import { z } from "zod";
import { route } from "@/server/http/handler";
import { requireSameOrigin } from "@/server/http/same-origin";
import { organisationService } from "@/server/modules/organisation/organisation.service";

// GET /api/v1/admin/verifications → { data: VerificationRequest[] } (admin)
export const GET = route({ auth: "admin" }, async () => organisationService.pendingVerifications());

// POST /api/v1/admin/verifications { userId, approve } → { data: { done: true } } (admin)
export const POST = route({ auth: "admin", body: z.object({ userId: z.string().uuid(), approve: z.boolean() }) }, async ({ req, body }) => {
  requireSameOrigin(req);
  return organisationService.review(body.userId, body.approve);
});
