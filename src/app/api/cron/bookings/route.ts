import { fromScheduler } from "@/lib/server/cron";
import { isPostgres } from "@/server/db/dialect";
import { transaction } from "@/server/db/transaction";
import { sweep } from "@/server/modules/booking/sweep";

/**
 * Every five minutes: GET /api/cron/bookings. Timeouts, session outcomes, releases and refunds, reminders.
 * Postgres only: on Oracle the GCODE_BOOKING_SWEEP job does this.
 */
export async function GET(request: Request) {
  if (!isPostgres() || !fromScheduler(request)) return new Response("Not found", { status: 404 });
  return Response.json(await transaction(sweep));
}
