import { route } from "@/server/http/handler";
import { lookupsService } from "@/server/modules/lookups/lookups.service";
import { lookupSearchQuerySchema } from "@/server/modules/opportunities/opportunities.schemas";

// GET /api/v1/lookups/skills?q= → { data: { id, name }[] } (up to 10 APPROVED skills)
export const GET = route({ auth: "user", query: lookupSearchQuerySchema }, async ({ query }) => lookupsService.skills(query.q));
