import { route } from "@/server/http/handler";
import { lookupsService } from "@/server/modules/lookups/lookups.service";
import { lookupSearchQuerySchema } from "@/server/modules/opportunities/opportunities.schemas";

// GET /api/v1/lookups/cities?q= → { data: { id, name, state }[] } (up to 10 active cities)
export const GET = route({ auth: "user", query: lookupSearchQuerySchema }, async ({ query }) => lookupsService.cities(query.q));
