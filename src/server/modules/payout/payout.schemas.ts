import { z } from "zod";

// API contract for the expert's payout account and earnings, shared with the browser (no server imports here).

export type { Earnings, PayoutAccount } from "../../../lib/booking/types";

/** A field as the old route read it (str()): anything but a string is empty. Checked, with its messages, by savePayoutAccount. */
const str = z.unknown().optional().transform((v) => (typeof v === "string" ? v : ""));

/**
 * PUT /api/v1/payout/account. The full account number / UPI id goes to the payment partner once and is never stored; the
 * database keeps only the beneficiary id and a masked label.
 */
export const savePayoutAccountSchema = z.object({
  method: z.unknown().optional().transform((v): "UPI" | "BANK" => (v === "BANK" ? "BANK" : "UPI")),
  holderName: str,
  upiId: str,
  accountNo: str,
  ifsc: str,
});
export type SavePayoutAccountBody = z.infer<typeof savePayoutAccountSchema>;
