import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { notificationsService } from "@/server/modules/notifications/notifications.service";

// GET /api/v1/notifications → the bell: the signed-in person's latest notifications and the unread count.
export const GET = route(
  { rateLimit: [perIp("notifications:read", 120, 10 * 60)] },
  async ({ user }) => notificationsService.list(user.userId),
);
