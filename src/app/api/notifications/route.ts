import { isResponse, limited } from "@/lib/server/guard";
import { asUser } from "@/server/http/direct-handler";
import { notificationsService } from "@/server/modules/notifications/notifications.service";
import { requireProfile } from "@/lib/server/profile";

/** The bell: the signed-in person's latest notifications and the unread count. GET /api/notifications */
export async function GET() {
  const ctx = await requireProfile();
  if (isResponse(ctx)) return ctx;
  const blocked = await limited([[`notifications:read:${ctx.session.userId}`, 120, 10 * 60]]);
  if (blocked) return blocked;
  return asUser(ctx.session.userId, "notifications:list", () => notificationsService.list(ctx.session.userId));
}
