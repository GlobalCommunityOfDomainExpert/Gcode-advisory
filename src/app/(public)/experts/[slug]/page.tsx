import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/molecules";
import { ExpertPublicView } from "@/components/profile-view/expert-public-view";
import { attempt } from "@/lib/server/attempt";
import { directoryService } from "@/server/modules/directory/directory.service";
import { getSession } from "@/lib/server/session";
import { clientIp } from "@/lib/server/guard";
import { hit } from "@/lib/server/rate-limit";
import { isBrowseOnly } from "@/lib/profile/types";
import { findRescueOffer } from "@/lib/server/rescue";
import { membersService } from "@/server/modules/members/members.service";
import { MemberActions } from "../../profiles/[id]/member-actions";
import { ContinueBanner } from "./_components/continue-banner";

const SLUG = /^[a-zA-Z0-9-]{1,60}$/;

const load = (slug: string) => attempt(() => directoryService.publicProfile(slug), "directory");

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  if (!SLUG.test(slug)) return { title: "Expert not found" };
  const res = await load(slug);
  if (!res.ok) return { title: "Expert not found", robots: { index: false } };
  const e = res.data;
  const title = e.headline ? `${e.name}, ${e.headline}` : e.name;
  const description = (e.pitch || e.bio || `Book a session with ${e.name} on GCODE.`).slice(0, 200);
  return { title, description, openGraph: { title, description, type: "profile" }, robots: { index: true, follow: true } };
}

/**
 * An expert's public page, at /experts/<slug>, laid out like the wireframe's visitor profile. Anyone can open it, signed in
 * or not; only published experts have one. Signed-out visitors are sent to sign in to book. Contact details are never shown
 * (there are none in the data). Sections with nothing in them are hidden.
 */
export default async function PublicExpertPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ keep?: string }> }) {
  const { slug } = await params;
  const { keep } = await searchParams;
  if (!SLUG.test(slug)) notFound();

  const ip = clientIp(new Request("http://x", { headers: await headers() }));
  if (!(await hit(`public-profile:${ip}`, 120, 10 * 60)).allowed) {
    return <EmptyState title="Too many requests" description="Please wait a few minutes and try again." />;
  }

  const [res, session] = await Promise.all([load(slug), getSession()]);
  if (!res.ok) {
    if (res.status === 404) notFound();
    return <EmptyState title="We couldn’t load this profile" description="Please refresh the page in a moment." />;
  }
  // someone with a paid session the expert could not keep is offered to continue with this expert
  let banner: React.ReactNode = null;
  let rescue: { serviceId: number; href: string } | undefined;
  const viewOnly = !!session && isBrowseOnly(session.roleName);
  if (session && !viewOnly && session.userId !== res.data.userId) {
    const found = await findRescueOffer(session.userId, res.data.userId);
    if (found) {
      // the service on this page that is the paid session: its button carries on with that, instead of starting a new booking
      rescue = { serviceId: found.offer.serviceId, href: `/experts/${slug}?keep=1` };
      banner = <ContinueBanner booking={found.booking} expertName={res.data.name} offer={found.offer} expiresAt={found.expiresAt} autoOpen={keep === "1"} />;
    }
  }
  // null = bookmarks aren't available (signed out, own page, or Oracle): no button
  const bookmarked = session && session.userId !== res.data.userId ? await membersService.isBookmarked(session.userId, res.data.userId).catch(() => null) : null;
  return (
    <>
      {bookmarked !== null && (
        <div className="mb-3 flex justify-end">
          <MemberActions id={res.data.userId} bookmarked={bookmarked} contactable={false} />
        </div>
      )}
      <ExpertPublicView e={res.data} session={session} banner={banner} rescue={rescue} viewOnly={viewOnly} />
    </>
  );
}
