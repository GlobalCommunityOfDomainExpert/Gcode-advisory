import { route } from "@/server/http/handler";
import { member } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// GET /api/v1/booking/:id/cancel-quote → { data: CancelQuote }
// What cancelling would cost right now. Read-only; the rules live in the booking backend.
export const GET = route({ params: bookingIdParamsSchema }, async ({ params, user }) => bookingService.cancelQuote(member(user), params.id));
