import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Briefcase } from "lucide-react";
import { ButtonLink } from "@/components/atoms";
import { EmptyState, PageNumbers } from "@/components/molecules";
import { PAGE_SIZE, pageFrom, pageHrefs, skipFor } from "@/lib/paging";
import { clientIp } from "@/lib/server/guard";
import { hit } from "@/lib/server/rate-limit";
import { getSessionUser } from "@/server/auth/session";
import { lookupsService } from "@/server/modules/lookups/lookups.service";
import { browseQuerySchema, canPost } from "@/server/modules/opportunities/opportunities.schemas";
import { opportunitiesService } from "@/server/modules/opportunities/opportunities.service";
import { BROWSE_KEYS, browseHref, type BrowseParams } from "@/lib/opportunities/browse-query";
import { BrowseControls } from "../../(app)/opportunities/_components/browse-controls";
import { SectionBanner } from "../_components/section-banner";
import { OpportunityList } from "../../(app)/opportunities/_components/opportunity-list";

export const metadata: Metadata = { title: "Opportunities" };

type Search = Partial<Record<keyof BrowseParams | "page" | "open", string>>;

const HEADINGS = {
  "": { title: "Jobs, internships and projects", text: "Roles and project work posted by the GCODE community." },
  JOB: { title: "Jobs", text: "Roles at startups, MSMEs and growing companies." },
  INTERNSHIP: { title: "Internships", text: "Real projects with mentorship, for students and freshers." },
  PROJECT: { title: "Projects", text: "Short-term and contract work for experts, freshers and teams." },
} as const;

/**
 * Open jobs, internships and projects, with exact filters. The server component calls the service directly. Open to everyone:
 * a signed-out visitor sees every page without who posted each, and opening a post asks them to sign in.
 */
export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await getSessionUser();
  const guest = !user;
  if (guest) {
    const ip = clientIp(new Request("http://x", { headers: await headers() }));
    if (!(await hit(`guest-opportunities:${ip}`, 90, 10 * 60)).allowed) {
      return <EmptyState icon={Briefcase} title="Too many requests" description="Please wait a few minutes and try again." />;
    }
  }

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
      <SectionBanner
        icon={Briefcase}
        eyebrow="Opportunities"
        title={HEADINGS[query.type ?? ""].title}
        text={`${HEADINGS[query.type ?? ""].text} ${guest ? "Sign in to open a post and apply." : "Your contact details are shared only when you apply and agree."}`}
        action={
          guest ? (
            <ButtonLink href="/opportunities/post" variant="accent">
              Post an opportunity
            </ButtonLink>
          ) : canPost(user.role) ? (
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
          {/* who posted is for members */}
          <OpportunityList guest={guest} items={guest ? items.map((o) => ({ ...o, posterName: "" })) : items} openId={openId} />
          <PageNumbers page={page} hrefs={pageHrefs(total, (n) => browseHref({ ...params, page: n }))} label="More opportunities" />
        </div>
      )}
    </>
  );
}
