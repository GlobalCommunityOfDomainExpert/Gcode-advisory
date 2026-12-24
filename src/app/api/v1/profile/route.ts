import { route } from "@/server/http/handler";
import { profileService } from "@/server/modules/profile/profile.service";

// GET /api/v1/profile → { data: { profile, completion } } (signed in)
export const GET = route({}, async ({ user }) => profileService.load(user));
