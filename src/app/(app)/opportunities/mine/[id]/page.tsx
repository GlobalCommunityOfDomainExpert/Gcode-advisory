import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { BackLink, PageHeader } from "@/components/layout";
import { Badge } from "@/components/atoms";
import { Banner } from "@/components/molecules";
import { CLOSE_REASON_LABEL, POST_STATUS_LABEL, POST_STATUS_TONE } from "@/lib/opportunities/labels";
import { getSessionUser } from "@/server/auth/session";
import { canPost, opportunityParamsSchema } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";
import { ApplicantsPanel } from "../../_components/applicants-panel";
import { OpportunityDetailView } from "../../_components/opportunity-detail";
import { orNotFound } from "../../_components/or-not-found";
import { PostStatusActions } from "../../_components/post-status-actions";

export const metadata: Metadata = { title: "Review post" };

/** The poster's review page: status buttons, the post, and applicants by status. Someone else's post is a 404. */
export default async function ReviewPostPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  if (!canPost(user.role)) redirect("/opportunities");
  const parsed = opportunityParamsSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const id = parsed.data.id;

  const m = await orNotFound(opportunitiesService.manage(id, user));
  const initial = await opportunitiesService.applications(id, { status: "APPLIED", limit: 25, offset: 0 }, user);
  const status = m.post.status;

  return (
    <>
      <PageHeader
        back={<BackLink href="/opportunities/mine">My posts</BackLink>}
        eyebrow="Review post"
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {m.post.title}
            <Badge tone={POST_STATUS_TONE[status]}>{POST_STATUS_LABEL[status]}</Badge>
          </span>
        }
        actions={<PostStatusActions id={id} actions={m.allowedActions} canEdit={m.canEdit} />}
      />
      <div className="space-y-8 pb-8">
        {status === "DRAFT" && <Banner tone="info">Only you can see this draft. Publish it to let people apply.</Banner>}
        {status === "PAUSED" && <Banner tone="warning">Paused: hidden from browse and not taking applications.</Banner>}
        {status === "CLOSED" && m.closeReason && <Banner tone="info">Closed: {CLOSE_REASON_LABEL[m.closeReason]}.</Banner>}
        <ApplicantsPanel id={id} counts={m.applicationCounts} initial={initial.items} />
        <section aria-labelledby="post-heading" className="border-border-light bg-surface-light space-y-4 rounded-md border p-6 shadow-sm">
          <h2 id="post-heading" className="text-h4 text-text-primary font-semibold">
            The post
          </h2>
          <OpportunityDetailView o={m.post} />
        </section>
      </div>
    </>
  );
}
