import { z } from "zod";
import { route } from "@/server/http/handler";
import { requireSameOrigin } from "@/server/http/same-origin";
import { membersService } from "@/server/modules/members/members.service";

const params = z.object({ id: z.string().uuid() });

// PUT / DELETE /api/v1/members/:id/bookmark → { data: { bookmarked } } (signed in)
export const PUT = route({ params }, async ({ req, user, params }) => {
  requireSameOrigin(req);
  return membersService.bookmark(user.userId, params.id, true);
});
export const DELETE = route({ params }, async ({ req, user, params }) => {
  requireSameOrigin(req);
  return membersService.bookmark(user.userId, params.id, false);
});
