import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema, reportBookingSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// POST /api/v1/booking/:id/report { type, note? } → { data: ProblemReport }
// Either person may report, once. When it is allowed is the booking backend's call.
export const POST = route(
  { params: bookingIdParamsSchema, body: reportBookingSchema, rateLimit: [perIp("booking:report", 20, 10 * 60)] },
  async ({ req, params, body, user }) => {
    sameOrigin(req);
    return bookingService.report(member(user), params.id, body);
  },
);
