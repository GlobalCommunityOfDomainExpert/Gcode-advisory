import "server-only";
import { AppError } from "@/server/http/errors";
import { savePayoutAccount, type SaveAccount } from "@/lib/server/payments";
import type { Earnings, PayoutAccount } from "@/lib/booking/types";
import * as payout from "./payout";
import { runAsUser, unwrap } from "../booking/booking.repository";
import type { SavePayoutAccountBody } from "./payout.schemas";

// The expert's payout account and earnings for /api/v1/payout/** and the server components. The TypeScript port on
// Postgres, the PL/SQL route on Oracle (booking.repository.ts). Throws AppError.

export const payoutService = {
  /** The payout account, masked. */
  async account(userId: string): Promise<PayoutAccount> {
    return unwrap(await runAsUser<PayoutAccount>(userId, (tx) => payout.account(tx, userId), { method: "GET", path: "/payouts/account" }));
  },

  /** What the expert has earned, what is on its way, and the payout history. */
  async earnings(userId: string): Promise<Earnings> {
    return unwrap(await runAsUser<Earnings>(userId, (tx) => payout.earnings(tx, userId), { method: "GET", path: "/payouts/earnings" }));
  },

  /** Registers the account with Cashfree (src/lib/server/payments.ts), then saves only the beneficiary id and the masked label. */
  async saveAccount(user: { userId: string; email?: string }, input: SavePayoutAccountBody): Promise<PayoutAccount> {
    const save: SaveAccount = (masked, serverKey) =>
      runAsUser<PayoutAccount>(user.userId, (tx) => payout.saveAccount(tx, user.userId, serverKey, masked), {
        method: "PUT",
        path: "/payouts/account",
        body: masked,
        serverKey,
      });
    const res = await savePayoutAccount({ email: user.email }, input, save);
    // our own 502/503 messages from savePayoutAccount (partner down, payouts not set up) are written for the expert to read
    if (!res.ok && (res.status === 502 || res.status === 503) && !/^HTTP \d+$/.test(res.message)) throw new AppError("UNAVAILABLE", res.message);
    return unwrap(res);
  },
};
