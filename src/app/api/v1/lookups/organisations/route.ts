import { z } from "zod";
import { route } from "@/server/http/handler";
import { findOrganisations } from "@/server/modules/lookups/organisations";
import { perIp } from "@/server/rate-limit/rate-limit";

// GET /api/v1/lookups/organisations?kind=company|school&q= → { data: { matches } } (signed in)
export const GET = route(
  { query: z.object({ kind: z.enum(["company", "school"]), q: z.string().trim().min(2).max(80) }), rateLimit: [perIp("lookup-org", 60, 60)] },
  async ({ query }) => ({ matches: await findOrganisations(query.kind, query.q) }),
);
