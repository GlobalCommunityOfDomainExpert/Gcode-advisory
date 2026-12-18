import { route } from "@/server/http/handler";
import { directoryService } from "@/server/modules/directory/directory.service";

// GET /api/v1/directory/filters → { data: { expertise, locations, services, maxPriceMinor, paymentsEnabled } } (signed in)
export const GET = route({}, async () => directoryService.filters());
