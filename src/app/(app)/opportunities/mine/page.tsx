import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { Badge } from "@/components/atoms";
import { EmptyState, PageNumbers } from "@/components/molecules";
import { timeAgo } from "@/lib/booking/time";
import { APPLICATION_STATUS_LABEL, POST_STATUS_LABEL, POST_STATUS_TONE, dayText } from "@/lib/opportunities/labels";
import { PAGE_SIZE, pageFrom, pageHrefs, skipFor } from "@/lib/paging";
import { getSessionUser } from "@/server/auth/session";
import { APPLICATION_STATUSES, POST_STATUSES, canPost, type PostStatus } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";
import { MineTabs, NewPostMenu, type MineTab } from "../_components/mine-controls";
import { SummaryLine } from "../_components/opportunity-detail";

export const metadata: Metadata = { title: "My posts" };

/** The poster's own opportunities, by status, with applicant counts. */
export default async function MyPostsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  if (!canPost(user.role)) redirect("/opportunities");

  const { status: rawStatus, page: rawPage } = await searchParams;
  const status = POST_STATUSES.find((s) => s === rawStatus) as PostStatus | undefined;
  const page = pageFrom(rawPage);
  const [{ items, total }, counts] = await Promise.all([
    opportunitiesService.mine({ status, limit: PAGE_SIZE, offset: skipFor(page) }, user),
    opportunitiesService.mineCounts(user),
  ]);
  const href = (n: number) => `/opportunities/mine?${new URLSearchParams({ ...(status && { status }), ...(n > 1 && { page: String(n) }) })}`;
  if (page > 1 && items.length === 0) redirect(href(1));
  const active: MineTab = status ?? "ALL";

  return (
    <>
      <PageHeader
        eyebrow="Opportunities"
        title="My posts"
        subtitle="Draft, publish and review the people who apply."
        actions={
          <>
            <MineTabs active={active} counts={counts} />
            <NewPostMenu />
          </>
        }
      />
      {items.length === 0 ? (
        <div className="border-border-hover bg-surface-light/60 rounded-md border-2 border-dashed">
          <EmptyState
            icon={ClipboardList}
            title={status ? `No ${POST_STATUS_LABEL[status].toLowerCase()} posts` : "No posts yet"}
            description="Post a job, internship or project. It stays a draft until you publish it."
            action={<NewPostMenu />}
          />
        </div>
      ) : (
        <div className="space-y-4 pb-8">
          <ul className="space-y-3">
            {items.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/opportunities/mine/${o.id}`}
                  className="border-border-light bg-surface-light hover:border-border-hover focus-visible:ring-primary flex flex-col gap-2 rounded-md border p-5 shadow-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h2 className="text-large text-text-primary font-semibold">{o.title}</h2>
                    <Badge tone={POST_STATUS_TONE[o.status]} size="sm">
                      {POST_STATUS_LABEL[o.status]}
                    </Badge>
                  </div>
                  <SummaryLine o={o} />
                  <p className="text-small text-text-secondary">
                    {APPLICATION_STATUSES.map((s) => `${o.applicationCounts[s]} ${APPLICATION_STATUS_LABEL[s].toLowerCase()}`).join(" · ")}
                  </p>
                  <p className="text-small text-text-secondary">
                    Apply by {dayText(o.applyBy)} · updated {timeAgo(o.updatedAt)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
          <PageNumbers page={page} hrefs={pageHrefs(total, href)} label="More posts" />
        </div>
      )}
    </>
  );
}
