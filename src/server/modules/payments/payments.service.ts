import "server-only";
import { cashfree } from "@globalcommunityofdomainexpert/cashfree";
import { AppError } from "@/server/http/errors";
import { bookingOfOrder, startPayment, verifyOrder, type Intent, type OpenOrder } from "@/lib/server/payments";
import type { BookingView, PaymentOrder } from "@/lib/booking/types";
import { toId } from "../booking/core";
import * as money from "../booking/money";
import { runAsUser, unwrap } from "../booking/booking.repository";
import { bookingService } from "../booking/booking.service";
import type { PaymentVerification, StubConfirmBody } from "./payments.schemas";

// Paying for a booking. The gateway work (Cashfree orders, verification) is unchanged in src/lib/server/payments.ts; this
// only runs its database calls as the signed-in person on either database (booking.repository.ts) and throws AppError.

const notFound = () => new AppError("NOT_FOUND", "That payment couldn’t be found.");

export const paymentsService = {
  /** Starts (or returns the still-open) payment order for a booking that is waiting for payment. */
  async start(userId: string, bookingId: string): Promise<PaymentOrder & { checkoutMode?: "sandbox" | "production" }> {
    const open: OpenOrder = () =>
      runAsUser<Intent | PaymentOrder>(userId, (tx) => money.createOrder(tx, toId(bookingId), userId), {
        method: "POST",
        path: `/bookings/${bookingId}/pay`,
        body: {},
      });
    return unwrap(await startPayment(open, bookingId));
  },

  /**
   * After the hosted checkout. The booking is read as the signed-in person (a stranger's order is a 404), Cashfree is asked
   * what really happened and the database told, and the booking comes back as it now stands with the gateway's answer.
   */
  async verify(userId: string, orderId: string): Promise<PaymentVerification> {
    const bookingId = bookingOfOrder(orderId);
    if (!bookingId) throw notFound();
    const mine = await bookingService.get(userId, bookingId);
    if (mine.role !== "requester") throw notFound();
    const cf = cashfree();
    const payment = cf ? await verifyOrder(orderId, cf) : "ERROR";
    return { booking: await bookingService.get(userId, bookingId), payment };
  },

  /** TEST GATEWAY ONLY: "the customer paid (or didn't)". The database refuses it (409) unless PAYMENT_GATEWAY = STUB. */
  async stubConfirm(userId: string, body: StubConfirmBody): Promise<BookingView> {
    return unwrap(
      await runAsUser<BookingView>(userId, (tx) => money.stubConfirm(tx, body.orderId, userId, body.outcome), {
        method: "POST",
        path: `/payments/${body.orderId}/stub-confirm`,
        body: { outcome: body.outcome },
      }),
    );
  },
};
