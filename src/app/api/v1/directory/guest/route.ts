import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { guestDirectoryQuerySchema } from "@/server/modules/directory/directory.schemas";
import { directoryService } from "@/server/modules/directory/directory.service";

// GET /api/v1/directory/guest?<same filters as /directory/experts> → { data: GuestDirectoryList } (public)
// The masked cards a signed-out visitor sees: no user id or slug, three pages of twelve at most.
export const GET = route(
  { auth: "public", query: guestDirectoryQuerySchema, rateLimit: [perIp("guest-directory", 90, 10 * 60)] },
  async ({ query }) => directoryService.guestSearch(query),
);
