import type { Metadata } from "next";
import { Briefcase } from "lucide-react";
import { BackLink } from "@/components/layout";
import { Banner } from "@/components/molecules";
import { getSessionUser } from "@/server/auth/session";
import { lookupsService } from "@/server/modules/lookups/lookups.service";
import { OPPORTUNITY_TYPES, canPost, type OpportunityType } from "@/server/modules/opportunities/opportunities.schemas";
import { SectionBanner } from "../../_components/section-banner";
import { PublicPost } from "./public-post";

export const metadata: Metadata = { title: "Post an opportunity" };

/** Anyone can write a post here; saving it needs an account that may post. */
export default async function PublicPostPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const user = await getSessionUser();
  const { type: raw } = await searchParams;
  const type: OpportunityType = OPPORTUNITY_TYPES.find((t) => t === raw) ?? "JOB";
  const allowed = !user || canPost(user.role);

  return (
    <>
      <div className="pt-4">
        <BackLink href="/opportunities">Opportunities</BackLink>
      </div>
      <SectionBanner icon={Briefcase} eyebrow="New post" title="Post an opportunity" text="Jobs, internships and projects. Every field is a clear choice, so the right people can find it." />
      <div className="pb-8">
        {allowed ? (
          <PublicPost lookups={await lookupsService.opportunityForm()} posterName={user?.fullName ?? "You"} type={type} guest={!user} />
        ) : (
          <Banner tone="info">Only domain experts, businesses and institutions can post. Your account type can browse and apply.</Banner>
        )}
      </div>
    </>
  );
}
