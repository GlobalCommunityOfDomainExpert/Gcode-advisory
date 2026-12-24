import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackLink, PageHeader } from "@/components/layout";
import { getSessionUser } from "@/server/auth/session";
import { lookupsService } from "@/server/modules/lookups/lookups.service";
import { canPost, opportunityParamsSchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";
import { PostForm } from "../../../_components/post-form";
import { orNotFound } from "../../../_components/or-not-found";

export const metadata: Metadata = { title: "Edit post" };

export default async function EditPostPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  if (!canPost(user.role)) redirect("/opportunities");
  const parsed = opportunityParamsSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const id = parsed.data.id;

  const [m, lookups] = await Promise.all([orNotFound(opportunitiesService.manage(id, user)), lookupsService.opportunityForm()]);
  if (!m.canEdit) redirect(`/opportunities/mine/${id}`);

  return (
    <>
      <PageHeader back={<BackLink href={`/opportunities/mine/${id}`}>Back to the post</BackLink>} eyebrow="Edit post" title={m.post.title} />
      <div className="pb-8">
        <PostForm lookups={lookups} posterName={user.fullName} type={m.post.type} edit={{ id, input: m.input, skills: m.post.skills }} />
      </div>
    </>
  );
}
