import { route } from "@/server/http/handler";
import { directoryQuerySchema } from "@/server/modules/directory/directory.schemas";
import { directoryService } from "@/server/modules/directory/directory.service";

// GET /api/v1/directory/experts?term=&domain=&location=&service=&price_min=&price_max=&bookable=1&sort=&page_skip=&page_len=
// → { data: { items, hasMore, total, bookable, paymentsEnabled } } (signed in)
export const GET = route({ query: directoryQuerySchema }, async ({ query }) => directoryService.search(query));
