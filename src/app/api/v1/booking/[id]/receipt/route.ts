import { route } from "@/server/http/handler";
import { perIp } from "@/server/rate-limit/rate-limit";
import { member } from "@/server/modules/booking/booking.access";
import { bookingIdParamsSchema } from "@/server/modules/booking/booking.schemas";
import { bookingService } from "@/server/modules/booking/booking.service";

// GET /api/v1/booking/:id/receipt → { data: Receipt }
// The receipt for a paid booking (the booker) or the earnings line (the expert).
export const GET = route(
  { params: bookingIdParamsSchema, rateLimit: [perIp("booking:receipt", 60, 10 * 60)] },
  async ({ params, user }) => bookingService.receipt(member(user), params.id),
);
