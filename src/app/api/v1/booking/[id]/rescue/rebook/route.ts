import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema, rebookRescueSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// POST /api/v1/booking/:id/rescue/rebook { serviceId, startAt } → { data: BookingView }
// Keep the paid session with that expert at that time.
export const POST = route(
  { params: bookingIdParamsSchema, body: rebookRescueSchema, rateLimit: [perIp("booking:rescue", 60, 10 * 60)] },
  async ({ req, params, body, user }) => {
    sameOrigin(req);
    return bookingService.rebookRescue(member(user), params.id, body);
  },
);
