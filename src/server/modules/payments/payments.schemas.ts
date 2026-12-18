import { z } from "zod";
import type { BookingView } from "../../../lib/booking/types";

// API contract for paying for a booking, shared with the browser (no server imports here). The amount is never sent by the
// browser: the database prices the order from the booking, and nothing the browser reports about a payment is believed.

export type { PaymentOrder } from "../../../lib/booking/types";

/** POST /api/v1/payments/verify { orderId }: the return page after the hosted checkout. A stranger's order is a 404. */
export const verifyPaymentSchema = z.object({
  orderId: z.unknown().optional().transform((v) => (typeof v === "string" ? v : "")),
});
export type VerifyPaymentBody = z.infer<typeof verifyPaymentSchema>;

/** What the gateway said about the order, as asked by the server. */
export type PaymentVerdict = "PAID" | "FAILED" | "PENDING" | "EXPIRED" | "ERROR";

export interface PaymentVerification {
  booking: BookingView;
  payment: PaymentVerdict;
}

/** POST /api/v1/payments/stub-confirm { orderId, outcome }. TEST GATEWAY ONLY: refused unless PAYMENT_GATEWAY = STUB. */
export const stubConfirmSchema = z.object({
  orderId: z.string({ message: "That payment couldn’t be found." }).regex(/^STUB_[a-f0-9]{32}$/, "That payment couldn’t be found."),
  outcome: z.enum(["SUCCESS", "FAILURE"], { message: "That payment couldn’t be found." }),
});
export type StubConfirmBody = z.infer<typeof stubConfirmSchema>;
