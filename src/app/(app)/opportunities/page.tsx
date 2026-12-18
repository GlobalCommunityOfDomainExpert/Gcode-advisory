import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Briefcase } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { ButtonLink } from "@/components/atoms";
import { EmptyState, PageNumbers } from "@/components/molecules";
import { PAGE_SIZE, pageFrom, pageHrefs, skipFor } from "@/lib/paging";
import { getSessionUser } from "@/server/auth/session";
import { lookupsService } from "@/server/modules/lookups/lookups.service";
import { browseQuerySchema, canPost } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";
import { BROWSE_KEYS, browseHref, type BrowseParams } from "@/lib/opportunities/browse-query";
import { BrowseControls } from "./_components/browse-controls";
import { OpportunityList } from "./_components/opportunity-list";

export const metadata: Metadata = { title: "Opportunities" };

type Search = Partial<Record<keyof BrowseParams | "page" | "open", string>>;

/** Open jobs, internships and projects, with exact filters. The server component calls the service directly. */
export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");

  const sp = await searchParams;
  const page = pageFrom(sp.page);
  const params = Object.fromEntries(BROWSE_KEYS.map((k) => [k, typeof sp[k] === "string" ? sp[k] : ""])) as unknown as BrowseParams;

  // A value the contract refuses (an old link, a hand-edited address) is dropped rather than failing the page.
  const raw: Record<string, string | number> = { limit: PAGE_SIZE, offset: skipFor(page) };
  for (const k of BROWSE_KEYS) {
    if (!params[k]) continue;
    if (browseQuerySchema.safeParse({ [k]: params[k] }).success) raw[k] = params[k];
    else params[k] = "";
  }
  const query = browseQuerySchema.parse(raw);

  const [{ items, total }, lookups] = await Promise.all([opportunitiesService.browse(query), lookupsService.opportunityForm()]);
  if (page > 1 && items.length === 0) redirect(browseHref(params));
  const openId = /^\d{1,12}$/.test(sp.open ?? "") ? Number(sp.open) : undefined;

  return (
    <>
      <PageHeader
        eyebrow="Opportunities"
        title="Jobs, internships and projects"
        subtitle="Posted by experts, businesses and institutions on GCODE. Your contact details are shared only when you apply and agree."
        actions={
          canPost(user.role) ? (
            <ButtonLink href="/opportunities/mine" variant="outline">
              My posts
            </ButtonLink>
          ) : undefined
        }
      />
      <BrowseControls params={params} lookups={lookups} total={total} />
      {items.length === 0 ? (
        <div className="border-border-hover bg-surface-light/60 rounded-md border-2 border-dashed">
          <EmptyState icon={Briefcase} title="No opportunities match" description="Try fewer filters, or check back soon: new posts appear here as soon as they open." />
        </div>
      ) : (
        <div className="pb-8">
          <OpportunityList items={items} openId={openId} />
          <PageNumbers page={page} hrefs={pageHrefs(total, (n) => browseHref({ ...params, page: n }))} label="More opportunities" />
        </div>
      )}
    </>
  );
}
