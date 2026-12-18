import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member } from "@/server/modules/booking/booking.access";
import { nextQuerySchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// GET /api/v1/booking/next?service=12 → { data: { days: NextDay[] } }
// The first three days (within 45) that have a slot.
export const GET = route(
  { query: nextQuerySchema, rateLimit: [perIp("booking:read", 600, 10 * 60)] },
  async ({ query, user }) => bookingService.next(member(user), query),
);
