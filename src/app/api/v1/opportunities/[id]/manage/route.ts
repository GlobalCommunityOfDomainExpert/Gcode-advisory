import { route } from "@/server/http/handler";
import { opportunityParamsSchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";

// GET /api/v1/opportunities/:id/manage → { data: ManagedOpportunity } (owner only; anyone else gets 404)
export const GET = route({ auth: "user", params: opportunityParamsSchema }, async ({ params, user }) =>
  opportunitiesService.manage(params.id, user),
);
