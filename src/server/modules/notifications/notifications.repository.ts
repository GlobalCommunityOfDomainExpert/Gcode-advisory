import { isPostgres } from "../../db/dialect";
import { standalone, type DbSource } from "../../db/transaction";

// Plain SQL for GCODE_NOTIFICATIONS and GCODE_NOTIFY_PREFS (grants: docs/sql/app-user/notifications.sql).
// Ported from the bell and settings half of GCODE_NOTIFY_API. Sending (notify) stays in PL/SQL until booking is ported.

export interface NotificationRow {
  id: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  created_at: string;
  unread: number;
}

export interface PrefsRow {
  email_on: string;
  in_app_on: string;
  quiet_on: string;
  quiet_from_min: number;
  quiet_to_min: number;
}

export function createNotificationsRepository(source: DbSource = standalone) {
  return {
    async unreadCount(userId: string): Promise<number> {
      const db = await source();
      const row = await db.queryOne<{ unread: number }>(
        `SELECT COUNT(*) AS unread FROM gcode_notifications
          WHERE user_id = :userId AND read_at IS NULL AND in_app = 'Y'`,
        { userId },
      );
      return Number(row?.unread ?? 0);
    },

    async latest(userId: string): Promise<NotificationRow[]> {
      const db = await source();
      const { rows } = await db.query<NotificationRow & Record<string, unknown>>(
        `SELECT id, type, title, body, link,
                TO_CHAR(${isPostgres() ? "created_at" : "SYS_EXTRACT_UTC(FROM_TZ(created_at, DBTIMEZONE))"}, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at,
                CASE WHEN read_at IS NULL THEN 1 ELSE 0 END AS unread
           FROM gcode_notifications
          WHERE user_id = :userId AND in_app = 'Y'
          ORDER BY gcode_notifications.created_at DESC, id DESC
          FETCH FIRST 20 ROWS ONLY`,
        { userId },
      );
      return rows;
    },

    /** One notification, or all of them when id is null. Only ever the caller's own. */
    async markRead(userId: string, id: number | null): Promise<void> {
      const db = await source();
      const one = id === null ? "" : " AND id = :id";
      await db.execute(
        `UPDATE gcode_notifications SET read_at = ${isPostgres() ? "CURRENT_TIMESTAMP" : "SYSTIMESTAMP"}
          WHERE user_id = :userId AND read_at IS NULL${one}`,
        id === null ? { userId } : { userId, id },
      );
    },

    /** Null until the person first changes a setting. */
    async prefs(userId: string): Promise<PrefsRow | null> {
      const db = await source();
      return db.queryOne<PrefsRow & Record<string, unknown>>(
        `SELECT email_on, in_app_on, quiet_on, quiet_from_min, quiet_to_min
           FROM gcode_notify_prefs WHERE user_id = :userId`,
        { userId },
      );
    },

    async savePrefs(userId: string, p: PrefsRow): Promise<void> {
      const db = await source();
      const binds = { userId, emailOn: p.email_on, inAppOn: p.in_app_on, quietOn: p.quiet_on, fromMin: p.quiet_from_min, toMin: p.quiet_to_min };
      if (isPostgres()) {
        await db.execute(
          `INSERT INTO gcode_notify_prefs (user_id, email_on, in_app_on, quiet_on, quiet_from_min, quiet_to_min)
           VALUES (:userId, :emailOn, :inAppOn, :quietOn, :fromMin, :toMin)
           ON CONFLICT (user_id) DO UPDATE SET email_on = excluded.email_on, in_app_on = excluded.in_app_on, quiet_on = excluded.quiet_on,
             quiet_from_min = excluded.quiet_from_min, quiet_to_min = excluded.quiet_to_min, updated_at = CURRENT_TIMESTAMP`,
          binds,
        );
        return;
      }
      await db.execute(
        `MERGE INTO gcode_notify_prefs t USING (SELECT TO_NUMBER(:userId) AS user_id FROM dual) s ON (t.user_id = s.user_id)
          WHEN MATCHED THEN UPDATE SET email_on = :emailOn, in_app_on = :inAppOn, quiet_on = :quietOn,
               quiet_from_min = :fromMin, quiet_to_min = :toMin, updated_at = SYSTIMESTAMP
          WHEN NOT MATCHED THEN INSERT (user_id, email_on, in_app_on, quiet_on, quiet_from_min, quiet_to_min)
               VALUES (s.user_id, :emailOn, :inAppOn, :quietOn, :fromMin, :toMin)`,
        binds,
      );
    },
  };
}

export type NotificationsRepository = ReturnType<typeof createNotificationsRepository>;
