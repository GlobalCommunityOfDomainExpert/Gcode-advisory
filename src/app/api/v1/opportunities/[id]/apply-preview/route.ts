import { route } from "@/server/http/handler";
import { ok } from "@/server/http/responses";
import { opportunityParamsSchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";

// GET /api/v1/opportunities/:id/apply-preview → { data: ApplyPreview }: exactly what applying would share, plus the
// consent text and version to send back. Never cached.
export const GET = route({ auth: "user", params: opportunityParamsSchema }, async ({ params, user }) =>
  ok(await opportunitiesService.applyPreview(params.id, user), { headers: { "Cache-Control": "no-store" } }),
);
