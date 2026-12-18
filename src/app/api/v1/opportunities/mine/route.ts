import { route } from "@/server/http/handler";
import { paginated } from "@/server/http/responses";
import { mineQuerySchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";

// GET /api/v1/opportunities/mine?status=&limit=&offset= → { data: MyPostSummary[], page } (posters only)
// Each post carries its applicant counts per status.
export const GET = route({ auth: "user", query: mineQuerySchema }, async ({ query, user }) => {
  const { items, total } = await opportunitiesService.mine(query, user);
  return paginated(items, { limit: query.limit, offset: query.offset, total, hasMore: query.offset + items.length < total });
});
