import { ServiceError } from "../../http/direct-handler";
import { toItem, toMinutes, toPrefs } from "./notifications.mapper";
import { createNotificationsRepository, type NotificationsRepository } from "./notifications.repository";
import { QUIET_TIME, type NotificationList, type NotificationPrefs } from "./notifications.schemas";

export function createNotificationsService(repo: NotificationsRepository = createNotificationsRepository()) {
  return {
    async list(userId: string): Promise<NotificationList> {
      const [unread, rows] = await Promise.all([repo.unreadCount(userId), repo.latest(userId)]);
      return { items: rows.map(toItem), unread };
    },

    async markRead(userId: string, id?: number): Promise<{ ok: true }> {
      await repo.markRead(userId, id ?? null);
      return { ok: true };
    },

    async prefs(userId: string): Promise<NotificationPrefs> {
      return toPrefs(await repo.prefs(userId));
    },

    /** Any subset of the five settings; the rest keep their value. Returns what is now saved. */
    async savePrefs(userId: string, patch: Partial<NotificationPrefs>): Promise<NotificationPrefs> {
      const next = { ...toPrefs(await repo.prefs(userId)), ...patch };
      for (const v of [next.quietFrom, next.quietTo]) {
        if (!QUIET_TIME.test(v)) throw new ServiceError(400, "Quiet hours must be a time like 22:00");
      }
      const yn = (on: boolean) => (on ? "Y" : "N");
      await repo.savePrefs(userId, {
        email_on: yn(next.emailOn),
        in_app_on: yn(next.inAppOn),
        quiet_on: yn(next.quietOn),
        quiet_from_min: toMinutes(next.quietFrom),
        quiet_to_min: toMinutes(next.quietTo),
      });
      return toPrefs(await repo.prefs(userId));
    },
  };
}

export const notificationsService = createNotificationsService();
