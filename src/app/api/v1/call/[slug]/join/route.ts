import { route } from "@/server/http/handler";
import { requireSameOrigin } from "@/server/http/same-origin";
import { perIp } from "@/server/rate-limit/rate-limit";
import { callSlugParamsSchema } from "@/server/modules/meeting/meeting.schemas";
import { meetingService } from "@/server/modules/meeting/meeting.service";

// POST /api/v1/call/:slug/join → { kind: "room", token, roomId } | { kind: "link", url, external } | { kind: "unavailable", reason, opensAt? }
// "Join now": the database decides who may enter and when; this makes or looks up the VideoSDK room and answers with this person's
// token for it (or the stand-in room's link). The lobby retries while it waits, hence the generous limit. Same-origin only, as before.
export const POST = route(
  {
    params: callSlugParamsSchema,
    rateLimit: [perIp("call:join", 120, 10 * 60)],
  },
  async ({ req, params, user }) => {
    requireSameOrigin(req);
    return meetingService.join(params.slug, user);
  },
);
