import { route } from "@/server/http/handler";
import { ok } from "@/server/http/responses";
import { perIp } from "@/server/rate-limit/rate-limit";
import { applyBodySchema, opportunityParamsSchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";

// POST /api/v1/opportunities/:id/apply { consent: true, consentVersion, sharePhone, source } → 201 { data: MyApplication }
// Contact details come from the account, never from the body. Already applied, closed, or an old consent version → 409.
export const POST = route(
  { auth: "user", params: opportunityParamsSchema, body: applyBodySchema, rateLimit: [perIp("opportunity-apply", 30, 60 * 60)] },
  async ({ params, body, user }) =>
    ok(await opportunitiesService.apply(params.id, body, user), { status: 201, headers: { "Cache-Control": "no-store" } }),
);
