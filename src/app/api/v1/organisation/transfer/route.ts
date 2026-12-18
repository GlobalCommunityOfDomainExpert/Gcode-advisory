import { z } from "zod";
import { route } from "@/server/http/handler";
import { requireSameOrigin } from "@/server/http/same-origin";
import { organisationService } from "@/server/modules/organisation/organisation.service";
import { perIp } from "@/server/rate-limit/rate-limit";

const rateLimit = [perIp("org-transfer", 10, 10 * 60)];

// POST /api/v1/organisation/transfer { email } → { data: { transferTo } } (signed in)
export const POST = route({ body: z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email.").max(254) }), rateLimit }, async ({ req, user, body }) => {
  requireSameOrigin(req);
  return organisationService.requestTransfer(user.userId, body.email);
});

// DELETE /api/v1/organisation/transfer → { data: { transferTo: "" } } (signed in)
export const DELETE = route({ rateLimit }, async ({ req, user }) => {
  requireSameOrigin(req);
  return organisationService.cancelTransfer(user.userId);
});
