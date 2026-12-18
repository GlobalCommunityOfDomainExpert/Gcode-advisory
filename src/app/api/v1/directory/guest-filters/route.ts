import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { directoryService } from "@/server/modules/directory/directory.service";

// GET /api/v1/directory/guest-filters → { data: DirectoryFilters } (public)
export const GET = route({ auth: "public", rateLimit: [perIp("guest-directory-filters", 90, 10 * 60)] }, async () => directoryService.filters());
