import { route } from "@/server/http/handler";
import { created, paginated } from "@/server/http/responses";
import { perIp } from "@/server/rate-limit/rate-limit";
import { browseQuerySchema, opportunityInputSchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";

// GET /api/v1/opportunities?type=&workMode=&engagement=&experienceLevel=&compType=&domainId=&skillId=&cityId=
//     &studyFieldId=&languageId=&q=&limit=&offset= → { data: OpportunitySummary[], page }
// Only OPEN posts whose apply-by day hasn't passed.
export const GET = route({ auth: "user", query: browseQuerySchema }, async ({ query }) => {
  const { items, total } = await opportunitiesService.browse(query);
  return paginated(items, { limit: query.limit, offset: query.offset, total, hasMore: query.offset + items.length < total });
});

// POST /api/v1/opportunities OpportunityInput → 201 { data: ManagedOpportunity } (a DRAFT; posters only)
export const POST = route(
  { auth: "user", body: opportunityInputSchema, rateLimit: [perIp("opportunity-create", 10, 60 * 60)] },
  async ({ body, user }) => created(await opportunitiesService.create(body, user)),
);
