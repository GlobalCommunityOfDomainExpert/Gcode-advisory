import { route } from "@/server/http/handler";
import { paginated } from "@/server/http/responses";
import { perIp } from "@/server/rate-limit/rate-limit";
import { applicationsQuerySchema, opportunityParamsSchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";

// GET /api/v1/opportunities/:id/applications?status=&limit=&offset= → { data: ApplicationView[], page }
// Owner only. Carries the contact details applicants consented to share, so never cached.
export const GET = route(
  { auth: "user", params: opportunityParamsSchema, query: applicationsQuerySchema, rateLimit: [perIp("opportunity-applicants", 200, 60 * 60)] },
  async ({ params, query, user }) => {
    const { items, total } = await opportunitiesService.applications(params.id, query, user);
    return paginated(
      items,
      { limit: query.limit, offset: query.offset, total, hasMore: query.offset + items.length < total },
      { headers: { "Cache-Control": "no-store" } },
    );
  },
);
