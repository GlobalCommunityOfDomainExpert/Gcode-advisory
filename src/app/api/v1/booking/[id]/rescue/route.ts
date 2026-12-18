import { route } from "@/server/http/handler";
import { member } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// GET /api/v1/booking/:id/rescue → { data: RescueOptions }
// What the booker can pick instead of a refund (another time with the same expert, or another expert at the same price).
export const GET = route({ params: bookingIdParamsSchema }, async ({ params, user }) => bookingService.rescueOptions(member(user), params.id));
