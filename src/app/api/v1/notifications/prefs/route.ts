import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { savePrefsSchema } from "@/server/modules/notifications/notifications.schemas";
import { notificationsService } from "@/server/modules/notifications/notifications.service";

// GET /api/v1/notifications/prefs → the signed-in person's own notification settings.
export const GET = route(
  { rateLimit: [perIp("notifications:prefs", 120, 10 * 60)] },
  async ({ user }) => notificationsService.prefs(user.userId),
);

// PUT /api/v1/notifications/prefs → changes any of the five settings (the rest keep their value) and returns them.
export const PUT = route(
  {
    body: savePrefsSchema,
    rateLimit: [perIp("notifications:prefs-write", 60, 10 * 60)],
  },
  async ({ body, user }) => notificationsService.savePrefs(user.userId, body),
);
