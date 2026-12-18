import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackLink, PageHeader } from "@/components/layout";
import { TYPE_LABEL } from "@/lib/opportunities/labels";
import { getSessionUser } from "@/server/auth/session";
import { lookupsService } from "@/server/modules/lookups/lookups.service";
import { OPPORTUNITY_TYPES, canPost, type OpportunityType } from "@/server/modules/opportunities/opportunities.schemas";
import { PostForm } from "../../_components/post-form";

export const metadata: Metadata = { title: "New post" };

export default async function NewPostPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  if (!canPost(user.role)) redirect("/opportunities");

  const { type: raw } = await searchParams;
  const type: OpportunityType = OPPORTUNITY_TYPES.find((t) => t === raw) ?? "JOB";
  const lookups = await lookupsService.opportunityForm();

  return (
    <>
      <PageHeader back={<BackLink href="/opportunities/mine">My posts</BackLink>} eyebrow="New post" title={`New ${TYPE_LABEL[type].toLowerCase()}`} subtitle="Every field is a clear choice, so the right people can find it." />
      <div className="pb-8">
        <PostForm lookups={lookups} posterName={user.fullName} type={type} />
      </div>
    </>
  );
}
