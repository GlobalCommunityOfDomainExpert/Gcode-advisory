import { route } from "@/server/http/handler";
import { callSlugParamsSchema } from "@/server/modules/meeting/meeting.schemas";
import { meetingService } from "@/server/modules/meeting/meeting.service";

// GET /api/v1/call/:slug/clock → { endAt, extendedMin, canExtend }
// The session's current end, for the call page's countdown (the expert may have extended it). Read-only: it does not count as joining.
export const GET = route({ params: callSlugParamsSchema }, async ({ params, user }) => meetingService.clock(params.slug, user));
