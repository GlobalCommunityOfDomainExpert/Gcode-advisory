import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { bookingActionBodySchema, bookingActionParamsSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// POST /api/v1/booking/:id/{accept|decline|cancel} { reason?, note? } → { data: BookingView }
// decline and cancel take a reason from the pick list. Who may do what is decided by the booking backend; "pay" has its own route.
export const POST = route(
  { params: bookingActionParamsSchema, body: bookingActionBodySchema, rateLimit: [perIp("booking:action", 60, 10 * 60)] },
  async ({ req, params, body, user }) => {
    sameOrigin(req);
    return bookingService.act(member(user), params.id, params.action, body);
  },
);
