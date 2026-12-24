import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { profileService } from "@/server/modules/profile/profile.service";

const rateLimit = [perIp("account-deactivate", 20, 10 * 60)];

// POST /api/v1/account/deactivate → { data: { deactivated: true } } (signed in)
// Pause the account: the profile is hidden, nobody can book it, sessions already booked stay.
export const POST = route({ rateLimit }, async ({ user }) => profileService.setDeactivated(user, true));

// DELETE /api/v1/account/deactivate → { data: { deactivated: false } } (signed in)
// Resume. The profile stays hidden until the person publishes it again.
export const DELETE = route({ rateLimit }, async ({ user }) => profileService.setDeactivated(user, false));
