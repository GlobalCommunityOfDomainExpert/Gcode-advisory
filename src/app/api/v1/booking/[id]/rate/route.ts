import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema, rateBookingSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// POST /api/v1/booking/:id/rate { stars: 1-5, comment? } → { data: BookingRating }
// Only the booker, only a completed session, once: the booking backend's rules.
export const POST = route(
  { params: bookingIdParamsSchema, body: rateBookingSchema, rateLimit: [perIp("booking:rate", 30, 10 * 60)] },
  async ({ req, params, body, user }) => {
    sameOrigin(req);
    return bookingService.rate(member(user), params.id, body);
  },
);
