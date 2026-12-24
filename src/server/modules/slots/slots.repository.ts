import { isPostgres } from "../../db/dialect";
import { canTakePaidSql } from "../../settings";
import { standalone, type DbSource } from "../../db/transaction";
import type { ExpertSchedule } from "./slots.schemas";

// Grants: docs/sql/app-user/directory.sql. Whether an expert can take paid sessions is worked out here from
// PAYMENTS_ENABLED and their payout account (GCODE_APP_SECRETS is not read).

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.FF3"Z"'`;

/** `:u0,:u1,…` and its binds, for a short list of ids. */
export function idList(ids: string[]): { sql: string; binds: Record<string, string> } {
  return {
    sql: ids.map((_, i) => `:u${i}`).join(","),
    binds: Object.fromEntries(ids.map((id, i) => [`u${i}`, id])),
  };
}

export function createSlotsRepository(source: DbSource = standalone) {
  async function rows<T>(sql: string, binds: Record<string, string>): Promise<T[]> {
    const db = await source();
    const res = await db.query<T & Record<string, unknown>>(sql, binds);
    return res.rows;
  }

  return {
    async expertOfService(serviceId: string): Promise<string | null> {
      const [row] = await rows<{ user_id: string }>(
        `SELECT CAST(user_id AS VARCHAR(40)) AS user_id FROM gcode_services WHERE id = :serviceId`,
        { serviceId },
      );
      return row?.user_id ?? null;
    },

    /** Schedules for up to a page of experts, in a fixed number of queries. */
    async schedules(userIds: string[]): Promise<Map<string, ExpertSchedule>> {
      const out = new Map<string, ExpertSchedule>(
        userIds.map((id) => [id, { listedAsProvider: false, canTakePaid: false, services: [], daysOff: [], busy: [] }]),
      );
      if (!userIds.length) return out;
      const { sql: ids, binds } = idList(userIds);

      const experts = await rows<{ user_id: string; provider: number; can_paid: number }>(
        `SELECT CAST(u.user_id AS VARCHAR(40)) AS user_id,
                CASE WHEN p.published = 'Y' AND p.engagement = 'PROVIDER' AND ro.role_name = 'EXPERT' THEN 1 ELSE 0 END AS provider,
                CASE WHEN ${canTakePaidSql("u.user_id")} THEN 1 ELSE 0 END AS can_paid
           FROM gcode_users u
           LEFT JOIN gcode_profiles p ON p.user_id = u.user_id
           LEFT JOIN gcode_roles ro ON ro.role_id = u.role_id
          WHERE u.user_id IN (${ids})`,
        binds,
      );
      for (const x of experts) {
        const e = out.get(x.user_id);
        if (e) Object.assign(e, { listedAsProvider: x.provider === 1, canTakePaid: x.can_paid === 1 });
      }

      const hours = await rows<{ service_id: number; weekday: number; start_min: number; end_min: number }>(
        `SELECT a.service_id, a.weekday, a.start_min, a.end_min
           FROM gcode_service_availability a JOIN gcode_services s ON s.id = a.service_id
          WHERE s.user_id IN (${ids})`,
        binds,
      );
      const weeks = new Map<number, Map<number, { startMin: number; endMin: number }>>();
      for (const h of hours) {
        const week = weeks.get(h.service_id) ?? new Map<number, { startMin: number; endMin: number }>();
        week.set(h.weekday, { startMin: h.start_min, endMin: h.end_min });
        weeks.set(h.service_id, week);
      }

      const services = await rows<{
        id: number; user_id: string; title: string; description: string | null; duration_min: number; buffer_min: number;
        rate_minor: number | null; window_mode: string; window_start: string | null; window_end: string | null;
      }>(
        `SELECT s.id, CAST(s.user_id AS VARCHAR(40)) AS user_id, COALESCE(t.name, 'Session') AS title, s.description, s.duration_min,
                s.buffer_min, s.rate_minor, s.window_mode, TO_CHAR(s.window_start, 'YYYY-MM-DD') AS window_start,
                TO_CHAR(s.window_end, 'YYYY-MM-DD') AS window_end
           FROM gcode_services s LEFT JOIN gcode_service_types t ON t.id = s.service_type_id
          WHERE s.user_id IN (${ids})
          ORDER BY s.user_id, s.sort_order, s.id`,
        binds,
      );
      for (const s of services) {
        out.get(s.user_id)?.services.push({
          id: s.id,
          title: s.title,
          description: s.description,
          durationMin: s.duration_min,
          bufferMin: s.buffer_min,
          rateMinor: s.rate_minor,
          windowMode: s.window_mode,
          windowStart: s.window_start,
          windowEnd: s.window_end,
          hours: weeks.get(s.id) ?? new Map(),
        });
      }

      const daysOff = await rows<{ user_id: string; date_from: string; date_to: string }>(
        `SELECT CAST(user_id AS VARCHAR(40)) AS user_id, TO_CHAR(date_from, 'YYYY-MM-DD') AS date_from, TO_CHAR(date_to, 'YYYY-MM-DD') AS date_to
           FROM gcode_days_off WHERE user_id IN (${ids})`,
        binds,
      );
      for (const d of daysOff) out.get(d.user_id)?.daysOff.push({ from: d.date_from, to: d.date_to });

      const now = isPostgres() ? "now()" : "SYSTIMESTAMP";
      const utc = (column: string) => (isPostgres() ? `${column} AT TIME ZONE 'utc'` : `SYS_EXTRACT_UTC(${column})`);
      // an unpaid booking stops blocking once its 15 minutes are up, whether or not the sweeper has run
      const busy = await rows<{ user_id: string; start_at: string; end_at: string }>(
        `SELECT CAST(expert_id AS VARCHAR(40)) AS user_id, TO_CHAR(${utc("start_at")}, ${ISO}) AS start_at,
                TO_CHAR(${utc("end_at")}, ${ISO}) AS end_at
           FROM gcode_bookings
          WHERE expert_id IN (${ids})
            AND (status IN ('PENDING', 'SCHEDULED') OR (status = 'PENDING_PAYMENT' AND expires_at > ${now}))
            AND end_at > ${now} - INTERVAL '1' DAY`,
        binds,
      );
      for (const b of busy) out.get(b.user_id)?.busy.push({ startMs: Date.parse(b.start_at), endMs: Date.parse(b.end_at) });
      return out;
    },
  };
}

export type SlotsRepository = ReturnType<typeof createSlotsRepository>;
