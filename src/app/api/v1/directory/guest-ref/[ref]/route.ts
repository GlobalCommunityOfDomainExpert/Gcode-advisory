import { route } from "@/server/http/handler";
import { guestRefParamsSchema } from "@/server/modules/directory/directory.schemas";
import { directoryService } from "@/server/modules/directory/directory.service";

// GET /api/v1/directory/guest-ref/:ref → { data: { slug } } (signed in)
// For someone who has signed in since: the profile page behind the guest preview they came from.
export const GET = route({ params: guestRefParamsSchema }, async ({ params }) => directoryService.refSlug(params.ref));
