import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// POST /api/v1/booking/:id/extend → { data: CallClockInfo }
// The expert gives a running session 15 more minutes. The booking backend decides who, when and how often.
export const POST = route(
  { params: bookingIdParamsSchema, rateLimit: [perIp("booking:extend", 10, 10 * 60)] },
  async ({ req, params, user }) => {
    sameOrigin(req);
    return bookingService.extend(member(user), params.id);
  },
);
