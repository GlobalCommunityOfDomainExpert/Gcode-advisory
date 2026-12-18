import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member } from "@/server/modules/booking/booking.access";
import { daysQuerySchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// GET /api/v1/booking/days?service=12&from=2026-10-01&span=31 → { data: { days: DayCount[] } }
// How many open slots each day has, for greying out the calendar.
export const GET = route(
  { query: daysQuerySchema, rateLimit: [perIp("booking:read", 600, 10 * 60)] },
  async ({ query, user }) => bookingService.days(member(user), query),
);
