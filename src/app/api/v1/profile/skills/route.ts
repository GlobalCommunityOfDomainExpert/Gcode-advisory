import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { skillsQuerySchema } from "@/server/modules/profile/profile.schemas";
import { profileService } from "@/server/modules/profile/profile.service";

// GET /api/v1/profile/skills?q=rea → { data: { skills: string[] } } (signed in)
// Type-ahead for the skills field: approved skills whose name (or a word in it) starts with `q`. A failed lookup is an
// empty list, so the field falls back to its own suggestions.
export const GET = route(
  { query: skillsQuerySchema, rateLimit: [perIp("profile-skills", 300, 10 * 60)] },
  async ({ query, user }) => profileService.searchSkills(user, query.q),
);
