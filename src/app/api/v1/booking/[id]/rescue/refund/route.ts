import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// POST /api/v1/booking/:id/rescue/refund → { data: BookingView }
// "No thanks, refund me". The refund starts now.
export const POST = route(
  { params: bookingIdParamsSchema, rateLimit: [perIp("booking:rescue", 60, 10 * 60)] },
  async ({ req, params, user }) => {
    sameOrigin(req);
    return bookingService.refundRescue(member(user), params.id);
  },
);
