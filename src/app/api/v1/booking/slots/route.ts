import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member } from "@/server/modules/booking/booking.access";
import { slotsQuerySchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// GET /api/v1/booking/slots?service=12&day=2026-10-20 → { data: { slots: Slot[] } }
// Open times for one service on one day.
export const GET = route(
  { query: slotsQuerySchema, rateLimit: [perIp("booking:read", 600, 10 * 60)] },
  async ({ query, user }) => bookingService.slots(member(user), query),
);
