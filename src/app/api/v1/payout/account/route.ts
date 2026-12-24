import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member, sameOrigin } from "@/server/modules/booking/booking.access";
import { savePayoutAccountSchema } from "@/server/modules/payout/payout.schemas";
import { payoutService } from "@/server/modules/payout/payout.service";

// GET /api/v1/payout/account → { data: PayoutAccount } (masked)
export const GET = route({}, async ({ user }) => payoutService.account(member(user)));

// PUT /api/v1/payout/account { method, holderName, upiId? | accountNo?, ifsc? } → { data: PayoutAccount }
// Registers the account with Cashfree and saves only the beneficiary id and the masked label.
export const PUT = route(
  { body: savePayoutAccountSchema, rateLimit: [perIp("payout:account", 20, 10 * 60)] },
  async ({ req, body, user }) => {
    sameOrigin(req);
    return payoutService.saveAccount({ userId: member(user), email: user.email }, body);
  },
);
