import { route } from "@/server/http/handler";
import { AppError } from "@/server/http/errors";
import { perIp } from "@/server/rate-limit/rate-limit";
import { SECTION_MAX_BYTES, sectionBodySchema, sectionParamsSchema } from "@/server/modules/profile/profile.schemas";
import { profileService } from "@/server/modules/profile/profile.service";

// PUT /api/v1/profile/:section → { data: { profile, completion } } (signed in)
// Saves one tab of the editor; the saved profile comes back.
export const PUT = route(
  {
    params: sectionParamsSchema,
    body: sectionBodySchema,
    rateLimit: [perIp("profile-write", 120, 10 * 60)],
  },
  async ({ params, body, req, user }) => {
    if (Number(req.headers.get("content-length") ?? 0) > SECTION_MAX_BYTES) throw AppError.badRequest("Request too large.");
    return profileService.saveSection(user, params.section, body);
  },
);
