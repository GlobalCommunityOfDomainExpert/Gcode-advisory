import { fromScheduler } from "@/lib/server/cron";
import { isPostgres } from "@/server/db/dialect";
import { transaction } from "@/server/db/transaction";
import { createBatch } from "@/server/modules/payout/payout";

/**
 * Weekly, Monday 10:00 IST: GET /api/cron/payouts. Queues the payouts that /api/cron/payments then sends.
 * Postgres only: on Oracle the GCODE_PAYOUT_BATCH job does this.
 */
export async function GET(request: Request) {
  if (!isPostgres() || !fromScheduler(request)) return new Response("Not found", { status: 404 });
  return Response.json({ created: await transaction(createBatch) });
}
