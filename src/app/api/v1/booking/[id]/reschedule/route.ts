import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema, proposeRescheduleSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// POST /api/v1/booking/:id/reschedule { startAt, reason, note? } → { data: BookingView }
// Suggest a new time for a confirmed session. The other person answers; the original time stands until they accept.
export const POST = route(
  { params: bookingIdParamsSchema, body: proposeRescheduleSchema, rateLimit: [perIp("booking:reschedule", 30, 10 * 60)] },
  async ({ req, params, body, user }) => {
    sameOrigin(req);
    return bookingService.proposeReschedule(member(user), params.id, body);
  },
);
