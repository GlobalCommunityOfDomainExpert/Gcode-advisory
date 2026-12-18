import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { verifyPaymentSchema } from "@/server/modules/payments/payments.schemas";
import { paymentsService } from "@/server/modules/payments/payments.service";

// POST /api/v1/payments/verify { orderId } → { data: { booking: BookingView, payment: PaymentVerdict } }
// The return page after the hosted checkout. The browser's word is not taken for anything: the server asks Cashfree.
export const POST = route(
  { body: verifyPaymentSchema, rateLimit: [perIp("booking:verify", 60, 10 * 60)] },
  async ({ req, body, user }) => {
    sameOrigin(req);
    return paymentsService.verify(member(user), body.orderId);
  },
);
