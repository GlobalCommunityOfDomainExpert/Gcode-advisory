import { route } from "@/server/http/handler";
import { lookupsService } from "@/server/modules/lookups/lookups.service";

// GET /api/v1/lookups/opportunity-form → { data: OpportunityFormLookups } (domains, cities, perks, study fields, languages)
export const GET = route({ auth: "user" }, async () => lookupsService.opportunityForm());
