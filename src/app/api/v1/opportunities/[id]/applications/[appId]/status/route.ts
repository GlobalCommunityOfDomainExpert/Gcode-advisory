import { route } from "@/server/http/handler";
import { ok } from "@/server/http/responses";
import { perIp } from "@/server/rate-limit/rate-limit";
import { applicationParamsSchema, applicationStatusBodySchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";

// POST /api/v1/opportunities/:id/applications/:appId/status { action: shortlist|hire|reject, rejectReason? }
// → { data: ApplicationView }. Owner only; wrong state → 409 CONFLICT.
export const POST = route(
  {
    auth: "user",
    params: applicationParamsSchema,
    body: applicationStatusBodySchema,
    rateLimit: [perIp("opportunity-status", 120, 10 * 60)],
  },
  async ({ params, body, user }) =>
    ok(await opportunitiesService.setApplicationStatus(params.id, params.appId, body, user), { headers: { "Cache-Control": "no-store" } }),
);
