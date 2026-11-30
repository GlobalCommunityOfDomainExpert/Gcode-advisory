import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Users } from "lucide-react";
import { ButtonLink } from "@/components/atoms";
import { getSession } from "@/lib/server/session";
import { BackLink } from "@/components/layout";
import { EmptyState } from "@/components/molecules";
import { ords } from "@/lib/server/ords";
import { clientIp } from "@/lib/server/guard";
import { hit } from "@/lib/server/rate-limit";
import type { GuestExpertProfile } from "@/lib/booking/types";
import { GuestProfile } from "../../_components/guest-profile";
import { LeavePreview } from "./_components/leave-preview";

const REF = /^[0-9a-f]{16}$/;

// A teaser is not a page for search engines: the real profile is.
export const metadata: Metadata = { title: "Expert preview", robots: { index: false, follow: false } };

/**
 * /directory/preview/<ref>: what a signed-out visitor sees of one expert. Initials instead of a name, the services, the first lines of the
 * bio and counts of what sits behind the sign-in. The database cut all of it; the page has nothing more to show.
 */
export default async function GuestPreviewPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  if (!REF.test(ref)) notFound();

  // Someone who has signed in since (Back from the sign-in page lands here) belongs in the full directory, not on a teaser.
  if (await getSession()) return <LeavePreview />;

  const ip = clientIp(new Request("http://x", { headers: await headers() }));
  if (!hit(`guest-preview:${ip}`, 60, 10 * 60).allowed) {
    return <EmptyState icon={Users} title="Too many requests" description="Please wait a few minutes and try again." />;
  }

  const res = await ords<GuestExpertProfile>(`/directory/guest/${ref}`);
  if (!res.ok) {
    // An old link: the expert may have been unpublished since. Say so and offer the directory, rather than a dead-end 404.
    if (res.status === 404) {
      return (
        <EmptyState
          icon={Users}
          title="This expert isn’t listed right now"
          description="They may have paused their profile. Browse the directory to find someone else."
          action={
            <ButtonLink href="/directory" size="sm">
              Back to the directory
            </ButtonLink>
          }
        />
      );
    }
    return <EmptyState icon={Users} title="We couldn’t load this preview" description="Please refresh the page in a moment." />;
  }
  return (
    <>
      <div className="pt-6">
        <BackLink href="/directory">Directory</BackLink>
      </div>
      <GuestProfile expert={res.data} />
    </>
  );
}
