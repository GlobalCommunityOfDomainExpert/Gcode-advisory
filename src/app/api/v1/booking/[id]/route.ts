import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// GET /api/v1/booking/:id → { data: BookingView }
// One booking, for either of its two people.
export const GET = route(
  { params: bookingIdParamsSchema, rateLimit: [perIp("booking:read", 600, 10 * 60)] },
  async ({ params, user }) => bookingService.get(member(user), params.id),
);
