import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { opportunityParamsSchema, postStatusBodySchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";

// POST /api/v1/opportunities/:id/status { action: activate|pause|resume|close, closeReason? } → { data: ManagedOpportunity }
// Wrong state → 409 CONFLICT.
export const POST = route(
  { auth: "user", params: opportunityParamsSchema, body: postStatusBodySchema, rateLimit: [perIp("opportunity-status", 120, 10 * 60)] },
  async ({ params, body, user }) => opportunitiesService.setStatus(params.id, body, user),
);
