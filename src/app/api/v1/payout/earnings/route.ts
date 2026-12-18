import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member } from "@/server/modules/booking/booking.access";
import { payoutService } from "@/server/modules/payout/payout.service";

// GET /api/v1/payout/earnings → { data: Earnings }
// What the expert has earned, what is on its way, and the payout history.
export const GET = route({ rateLimit: [perIp("payout:earnings", 60, 10 * 60)] }, async ({ user }) => payoutService.earnings(member(user)));
