import { attempt } from "@/lib/server/attempt";
import { bookingService } from "@/server/modules/booking/booking.service";
import type { BookingView, RescueExpert } from "@/lib/booking/types";

export interface RescueOffer {
  booking: BookingView;
  /** What this expert is offered for the paid session: their service and the times we suggest. */
  offer: { serviceId: number; slots: string[] };
  expiresAt: string;
}

/**
 * Does the signed-in person have a paid session an expert could not keep, and is `expertId` one of the experts offered for it (the
 * original one at a new time, or a same-price alternative)? Used by the expert's profile and the booking page so that picking the
 * same service there carries on with the paid session instead of starting a new booking that asks for payment.
 * `userId` is the session's user.
 */
export async function findRescueOffer(userId: string, expertId: string): Promise<RescueOffer | null> {
  const mine = await attempt(() => bookingService.list(userId, { tab: "upcoming", skip: 0, len: 20 }));
  const booking = mine.ok ? mine.data.items.find((b) => b.role === "requester" && b.actions.includes("rescue")) : undefined;
  if (!booking) return null;
  const opts = await attempt(() => bookingService.rescueOptions(userId, String(booking.id)));
  if (!opts.ok) return null;
  const o = opts.data;
  const offer: { serviceId: number; slots: string[] } | RescueExpert | undefined = o.sameExpert?.expertId === expertId ? o.sameExpert : o.others.find((x) => x.expertId === expertId);
  if (!offer || offer.slots.length === 0) return null;
  return { booking, offer: { serviceId: offer.serviceId, slots: offer.slots }, expiresAt: o.expiresAt };
}
