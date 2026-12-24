import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { markReadSchema } from "@/server/modules/notifications/notifications.schemas";
import { notificationsService } from "@/server/modules/notifications/notifications.service";

// POST /api/v1/notifications/read { id } marks one, {} marks all → { ok: true }. Only the caller's own.
export const POST = route(
  {
    body: markReadSchema,
    rateLimit: [perIp("notifications:mark", 120, 10 * 60)],
  },
  async ({ body, user }) => notificationsService.markRead(user.userId, body.id),
);
