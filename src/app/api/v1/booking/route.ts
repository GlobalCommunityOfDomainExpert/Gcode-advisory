import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { created } from "@/server/http/responses";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { createBookingSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// POST /api/v1/booking { serviceId, startAt, note } → 201 { data: BookingView }
// Paid ones come back PENDING_PAYMENT with a 15-minute hold. The caller is the session's user, never the body's.
export const POST = route(
  { body: createBookingSchema, rateLimit: [perIp("booking:create", 20, 10 * 60)] },
  async ({ req, body, user }) => {
    sameOrigin(req);
    return created(await bookingService.create(member(user), body));
  },
);
