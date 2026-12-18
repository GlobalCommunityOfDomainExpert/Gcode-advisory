import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema } from "@/server/modules/booking/booking.schemas";
import { paymentsService } from "@/server/modules/payments/payments.service";

// POST /api/v1/booking/:id/pay → { data: PaymentOrder & { checkoutMode? } }
// Starts (or returns the still-open) payment order for a booking that is waiting for payment. With Cashfree the order is
// created here (the database never calls the gateway), then saved with the booking.
export const POST = route(
  { params: bookingIdParamsSchema, rateLimit: [perIp("booking:pay", 30, 10 * 60)] },
  async ({ req, params, user }) => {
    sameOrigin(req);
    return paymentsService.start(member(user), params.id);
  },
);
