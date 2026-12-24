import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { stubConfirmSchema } from "@/server/modules/payments/payments.schemas";
import { paymentsService } from "@/server/modules/payments/payments.service";

// POST /api/v1/payments/stub-confirm { orderId, outcome } → { data: BookingView }
// TEST GATEWAY ONLY: the database refuses it (409) unless PAYMENT_GATEWAY = STUB, so in production it moves no money.
export const POST = route(
  { body: stubConfirmSchema, rateLimit: [perIp("booking:pay", 30, 10 * 60)] },
  async ({ req, body, user }) => {
    sameOrigin(req);
    return paymentsService.stubConfirm(member(user), body);
  },
);
