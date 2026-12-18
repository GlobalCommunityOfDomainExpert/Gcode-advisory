import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { opportunityInputSchema, opportunityParamsSchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";

// GET /api/v1/opportunities/:id → { data: OpportunityDetail } (with the caller's own application, if any)
export const GET = route({ auth: "user", params: opportunityParamsSchema }, async ({ params, user }) =>
  opportunitiesService.detail(params.id, user),
);

// PATCH /api/v1/opportunities/:id OpportunityInput → { data: ManagedOpportunity } (owner; DRAFT, OPEN or PAUSED)
export const PATCH = route(
  { auth: "user", params: opportunityParamsSchema, body: opportunityInputSchema, rateLimit: [perIp("opportunity-edit", 60, 60 * 60)] },
  async ({ params, body, user }) => opportunitiesService.update(params.id, body, user),
);
