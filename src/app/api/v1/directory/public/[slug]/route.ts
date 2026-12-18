import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { publicSlugParamsSchema } from "@/server/modules/directory/directory.schemas";
import { directoryService } from "@/server/modules/directory/directory.service";

// GET /api/v1/directory/public/:slug → { data: PublicExpert } (public)
// The page anyone can open at /experts/<slug>. 404 when unpublished or unknown.
export const GET = route(
  { auth: "public", params: publicSlugParamsSchema, rateLimit: [perIp("public-profile", 120, 10 * 60)] },
  async ({ params }) => directoryService.publicProfile(params.slug),
);
