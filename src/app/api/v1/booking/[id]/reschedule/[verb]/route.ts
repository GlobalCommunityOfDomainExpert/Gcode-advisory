import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { rescheduleVerbParamsSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// POST /api/v1/booking/:id/reschedule/{accept|decline|withdraw} → { data: BookingView }
// The other person accepts or declines; the person who suggested it can withdraw.
export const POST = route(
  { params: rescheduleVerbParamsSchema, rateLimit: [perIp("booking:reschedule-answer", 60, 10 * 60)] },
  async ({ req, params, user }) => {
    sameOrigin(req);
    return bookingService.answerReschedule(member(user), params.id, params.verb);
  },
);
