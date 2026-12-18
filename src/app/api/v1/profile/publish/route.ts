import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { profileService } from "@/server/modules/profile/profile.service";

// POST /api/v1/profile/publish → { data: { profile, completion } } (signed in)
// Go live. Refused below 100% (409), checked from the stored profile.
export const POST = route({ rateLimit: [perIp("profile-publish", 30, 10 * 60)] }, async ({ user }) => profileService.setPublished(user, true));

// DELETE /api/v1/profile/publish → { data: { profile, completion } } (signed in)
// Take the profile down. Always allowed.
export const DELETE = route({}, async ({ user }) => profileService.setPublished(user, false));
