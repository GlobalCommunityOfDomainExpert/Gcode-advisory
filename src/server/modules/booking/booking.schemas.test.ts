import { describe, expect, it } from "vitest";
import {
  bookingActionParamsSchema,
  bookingReasonSchema,
  createBookingSchema,
  daysQuerySchema,
  proposeRescheduleSchema,
  rateBookingSchema,
  rebookRescueSchema,
  reportBookingSchema,
} from "./booking.schemas";
import { savePayoutAccountSchema } from "../payout/payout.schemas";
import { stubConfirmSchema } from "../payments/payments.schemas";

// The checks and messages of the old /api/booking routes, now as the /api/v1 contract.

const messageOf = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues[0]?.message;

describe("booking contract", () => {
  it("reads a new booking as the old route did: id as text or number, trimmed note, the same messages", () => {
    expect(createBookingSchema.parse({ serviceId: "12", startAt: "2026-10-20T04:30:00Z", note: "  About my pitch deck  " })).toEqual({
      serviceId: 12,
      startAt: "2026-10-20T04:30:00Z",
      note: "About my pitch deck",
    });
    expect(createBookingSchema.parse({ serviceId: 12, startAt: "2026-10-20T04:30:00Z", note: "About my pitch deck" }).serviceId).toBe(12);
    expect(messageOf(createBookingSchema.safeParse({ serviceId: "x", startAt: "2026-10-20T04:30:00Z", note: "About my pitch deck" }))).toBe("Choose a service and a time.");
    expect(messageOf(createBookingSchema.safeParse({ serviceId: 12, startAt: "2026-10-20T04:30:00Z" }))).toBe("Write at least 10 characters to the expert.");
    expect(messageOf(createBookingSchema.safeParse({ serviceId: 12, startAt: "2026-10-20T04:30:00Z", note: "x".repeat(1001) }))).toBe(
      "Your message is too long (1000 characters at most).",
    );
  });

  it("checks the calendar query", () => {
    expect(daysQuerySchema.parse({ service: "12", from: "2026-10-01" })).toEqual({ service: "12", from: "2026-10-01", span: 31 });
    expect(daysQuerySchema.safeParse({ service: "12", from: "2026-10-01", span: "63" }).success).toBe(false);
    expect(messageOf(daysQuerySchema.safeParse({ service: "12" }))).toBe("Choose a service and a month.");
  });

  it("only knows accept, decline and cancel, and wants a reason code for the last two", () => {
    expect(bookingActionParamsSchema.safeParse({ id: "42", action: "pay" }).success).toBe(false);
    expect(bookingActionParamsSchema.parse({ id: "42", action: "cancel" })).toEqual({ id: "42", action: "cancel" });
    expect(messageOf(bookingReasonSchema.safeParse({ reason: "busy", note: "" }))).toBe("Choose a reason.");
    expect(bookingReasonSchema.parse({ reason: "EXPERT_BUSY", note: "" })).toEqual({ reason: "EXPERT_BUSY", note: "" });
  });

  it("rates, reports, reschedules and rebooks with the old rules", () => {
    expect(rateBookingSchema.parse({ stars: 5 })).toEqual({ stars: 5, comment: "" });
    expect(messageOf(rateBookingSchema.safeParse({ stars: 6 }))).toBe("Choose 1 to 5 stars.");
    expect(messageOf(reportBookingSchema.safeParse({ type: "OTHER", note: "no" }))).toBe("Please say what happened (at least 5 characters).");
    expect(messageOf(reportBookingSchema.safeParse({ type: "NOPE" }))).toBe("Choose what went wrong.");
    expect(proposeRescheduleSchema.parse({ startAt: " 2026-10-20T04:30:00.000Z ", reason: "CLASH" })).toEqual({ startAt: "2026-10-20T04:30:00.000Z", reason: "CLASH", note: "" });
    expect(messageOf(rebookRescueSchema.safeParse({ serviceId: "12", startAt: "2026-10-20T04:30:00Z" }))).toBe("Choose one of the times shown.");
  });

  it("reads the payout form and the stub gateway's body as the old routes did", () => {
    expect(savePayoutAccountSchema.parse({ method: "nope", holderName: "Asha", upiId: 7 })).toEqual({ method: "UPI", holderName: "Asha", upiId: "", accountNo: "", ifsc: "" });
    expect(stubConfirmSchema.safeParse({ orderId: `STUB_${"a".repeat(32)}`, outcome: "SUCCESS" }).success).toBe(true);
    expect(messageOf(stubConfirmSchema.safeParse({ orderId: "GCB1N1", outcome: "SUCCESS" }))).toBe("That payment couldn’t be found.");
  });
});
