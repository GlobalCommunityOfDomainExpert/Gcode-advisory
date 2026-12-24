import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/server/session";
import { CALL_SLUG, type JoinInfo } from "@/server/modules/meeting/meeting.schemas";
import { meetingService } from "@/server/modules/meeting/meeting.service";
import { LocalRoom } from "../_components/local-room";

export const metadata: Metadata = { title: "In call" };

/**
 * The LOCAL provider's stand-in room, so tests and laptops need no video account. It asks the backend again, so the same
 * rules apply: only the two people, only while the room is open. The Zoho provider never uses this page.
 */
export default async function LocalRoomPage({ params }: { params: Promise<{ slug: string }> }) {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  const slug = (await params).slug.toLowerCase();
  if (!CALL_SLUG.test(slug)) notFound();

  const info: JoinInfo | null = await meetingService.info(slug, session.userId).catch(() => null);
  if (!info) notFound();
  if (info.state !== "OPEN" || info.provider !== "LOCAL") redirect(`/call/${slug}`);

  return <LocalRoom title={info.serviceTitle} who={info.otherName} name={session.fullName || "You"} leaveHref="/bookings" endAt={info.endAt} slug={info.slug} bookingId={info.bookingId} />;
}
