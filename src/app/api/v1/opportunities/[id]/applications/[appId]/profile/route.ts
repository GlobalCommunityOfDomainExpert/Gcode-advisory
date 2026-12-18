import { route } from "@/server/http/handler";
import { ok } from "@/server/http/responses";
import { perIp } from "@/server/rate-limit/rate-limit";
import { applicationParamsSchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";

// GET /api/v1/opportunities/:id/applications/:appId/profile → { data: ApplicantProfile } (owner only; never cached)
export const GET = route(
  { auth: "user", params: applicationParamsSchema, rateLimit: [perIp("opportunity-profile", 200, 60 * 60)] },
  async ({ params, user }) =>
    ok(await opportunitiesService.applicantProfile(params.id, params.appId, user), { headers: { "Cache-Control": "no-store" } }),
);
