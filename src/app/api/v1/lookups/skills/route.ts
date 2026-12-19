import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { lookupsService } from "@/server/modules/lookups/lookups.service";
import { lookupSearchQuerySchema } from "@/server/modules/opportunities/opportunities.schemas";

// GET /api/v1/lookups/skills?q= → { data: { id, name }[] } (up to 10 APPROVED skills)
// Open to visitors too, who write a post before they sign in.
export const GET = route(
  { auth: "public", query: lookupSearchQuerySchema, rateLimit: [perIp("skill-lookup", 120, 10 * 60)] },
  async ({ query }) => lookupsService.skills(query.q),
);
