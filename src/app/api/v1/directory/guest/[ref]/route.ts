import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { guestRefParamsSchema } from "@/server/modules/directory/directory.schemas";
import { directoryService } from "@/server/modules/directory/directory.service";

// GET /api/v1/directory/guest/:ref → { data: GuestExpertProfile } (public)
// One expert's preview for a signed-out visitor, with the current role held back. 404 when no longer listed.
export const GET = route(
  { auth: "public", params: guestRefParamsSchema, rateLimit: [perIp("guest-preview", 60, 10 * 60)] },
  async ({ params }) => directoryService.guestProfile(params.ref),
);
