import { route } from "@/server/http/handler";
import { expertIdParamsSchema } from "@/server/modules/directory/directory.schemas";
import { directoryService } from "@/server/modules/directory/directory.service";

// GET /api/v1/directory/experts/:id → { data: ExpertPage } (signed in)
// One expert with every bookable service. Unpublished looks the same as missing (404).
export const GET = route({ params: expertIdParamsSchema }, async ({ params }) => directoryService.expert(params.id));
