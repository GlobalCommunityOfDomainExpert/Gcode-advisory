import { z } from "zod";
import { route } from "@/server/http/handler";
import { membersService } from "@/server/modules/members/members.service";
import { perIp } from "@/server/rate-limit/rate-limit";

// GET /api/v1/members/:id/contact → { data: { contacts } } (signed in). Rate limited so contacts can't be harvested.
export const GET = route({ params: z.object({ id: z.string().uuid() }), rateLimit: [perIp("member-contact", 20, 60 * 60)] }, async ({ user, params }) =>
  membersService.contact(user.userId, params.id),
);
