import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { SearchX, Users } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { ButtonLink } from "@/components/atoms";
import { EmptyState, PageNumbers } from "@/components/molecules";
import { PAGE_SIZE, pageFrom, pageHrefs } from "@/lib/paging";
import { attempt } from "@/lib/server/attempt";
import { getSession } from "@/lib/server/session";
import { isBrowseOnly } from "@/lib/profile/types";
import { clientIp } from "@/lib/server/guard";
import { hit } from "@/lib/server/rate-limit";
import { GUEST_PAGE_SIZE, guestAsCard } from "@/lib/booking/guest";
import type { DirectoryFilters, DirectoryList, DirectorySort, GuestDirectoryList } from "@/lib/booking/types";
import { parseDirectoryParams } from "@/server/modules/directory/directory.schemas";
import { directoryService } from "@/server/modules/directory/directory.service";
import { directoryHref, type DirectoryQuery } from "@/lib/booking/directory-query";
import { DirectoryControls } from "./_components/directory-controls";
import { ExpertCardView } from "./_components/expert-card";
import { GuestHero, GuestJoin } from "./_components/guest-directory";
import { MemberDirectory } from "./_components/member-directory";
import { DirectoryTabs } from "./_components/directory-tabs";
import { MEMBER_TABS } from "@/server/modules/members/members.types";

export const metadata: Metadata = { title: "Directory" };

const SORTS: DirectorySort[] = ["relevance", "rating", "price"];
const NO_FILTERS: DirectoryFilters = { expertise: [], locations: [], services: [], maxPriceMinor: 0, paymentsEnabled: false };

/** A value typed into the address: no control characters, trimmed, cut to a sensible length. */
const clean = (raw: string | undefined, max: number) => (raw ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);

/**
 * Domain experts, laid out like the wireframe's directory without its tabs: a filter card (search and chips), a sticky toolbar (count,
 * applied filters, Bookable now, sort) and the card grid, 25 a page. Search, filters, sort and page all live in the address. Honest
 * bookability, and a Book button only where it applies.
 *
 * Open to everyone. A signed-out visitor gets the same filters and cards from the masked guest endpoints, as one page of 12 with a
 * welcome band above and the way to join below. Sign-in and sign-up come back to the same search or expert.
 */
export default async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ term?: string; domain?: string; location?: string; service?: string; price_min?: string; price_max?: string; bookable?: string; sort?: string; page?: string; tab?: string; q?: string }>;
}) {
  const session = await getSession();
  const guest = !session;
  const viewOnly = !!session && isBrowseOnly(session.roleName);
  if (guest) {
    const ip = clientIp(new Request("http://x", { headers: await headers() }));
    if (!(await hit(`guest-directory:${ip}`, 90, 10 * 60)).allowed) {
      return <EmptyState icon={Users} title="Too many requests" description="Please wait a few minutes and try again." />;
    }
  }

  const sp = await searchParams;
  const tab = MEMBER_TABS.find((t) => t.key === sp.tab)?.key ?? "experts";
  // signed-out visitors only ever see the masked experts list
  if (session && tab !== "experts") {
    return (
      <>
        <PageHeader eyebrow="Directory" title="Find your people" subtitle="Students, businesses, institutions and investors on GCODE." />
        <DirectoryTabs active={tab} />
        <MemberDirectory viewer={session.userId} tab={tab} term={clean(sp.q, 60)} page={Math.min(Math.max(Number(sp.page) || 0, 0), 500)} />
      </>
    );
  }
  const query: DirectoryQuery = {
    term: clean(sp.term, 40),
    domain: clean(sp.domain, 100),
    location: clean(sp.location, 100),
    service: clean(sp.service, 100),
    priceMin: /^\d{1,7}$/.test(sp.price_min ?? "") ? String(Number(sp.price_min)) : "",
    priceMax: /^\d{1,7}$/.test(sp.price_max ?? "") ? String(Number(sp.price_max)) : "",
    bookable: sp.bookable === "1",
    sort: SORTS.find((s) => s === sp.sort) ?? "relevance",
  };
  const page = guest ? 1 : pageFrom(sp.page);
  const size = guest ? GUEST_PAGE_SIZE : PAGE_SIZE;

  const params = new URLSearchParams({ term: query.term, page_skip: String((page - 1) * size), page_len: String(size), sort: query.sort });
  if (query.domain) params.set("domain", query.domain);
  if (query.location) params.set("location", query.location);
  if (query.service) params.set("service", query.service);
  if (query.priceMin) params.set("price_min", query.priceMin);
  if (query.priceMax) params.set("price_max", query.priceMax);
  if (query.bookable) params.set("bookable", "1");

  const [res, filters] = await Promise.all([
    attempt<DirectoryList | GuestDirectoryList>(() => (guest ? directoryService.guestSearch(parseDirectoryParams(params, true)) : directoryService.search(parseDirectoryParams(params))), "directory"),
    attempt(() => directoryService.filters(), "directory"),
  ]);

  // a page past the end (an old link, or the list just got shorter) goes back to the first page
  if (res.ok && page > 1 && res.data.items.length === 0) redirect(directoryHref(query));

  const filtered = !!(query.term || query.domain || query.location || query.service || query.priceMin || query.priceMax || query.bookable);
  const returnTo = directoryHref(query);

  return (
    <>
      {guest && !filtered && res.ok ? (
        <GuestHero list={res.data as GuestDirectoryList} areas={filters.ok ? filters.data.expertise : []} query={query} />
      ) : (
        <PageHeader eyebrow="Directory" title="Find your people" subtitle="Learn from people who’ve done it. Book a 1:1 call with any expert who has an open service." />
      )}
      {!guest && <DirectoryTabs active="experts" />}
      {!res.ok ? (
        <EmptyState icon={Users} title="We couldn’t load the directory" description="Please refresh the page in a moment." />
      ) : (
        <>
          <DirectoryControls query={query} filters={filters.ok ? filters.data : NO_FILTERS} total={res.data.total} bookable={res.data.bookable} />
          {res.data.items.length === 0 ? (
            filtered ? (
              <EmptyState
                icon={SearchX}
                title="No matches"
                description="Try removing a filter or searching for something broader."
                action={
                  <ButtonLink href="/directory" variant="secondary" size="sm">
                    Clear filters
                  </ButtonLink>
                }
              />
            ) : (
              <EmptyState icon={Users} title="No experts yet" description="Experts appear here once they finish and publish their profile." />
            )
          ) : (
            <>
              <div className="grid gap-6 pt-2 pb-6 sm:grid-cols-2 xl:grid-cols-3">
                {"ref" in res.data.items[0]
                  ? (res.data as GuestDirectoryList).items.map((g) => <ExpertCardView key={g.ref} expert={guestAsCard(g)} paymentsEnabled={res.data.paymentsEnabled} guest />)
                  : (res.data as DirectoryList).items.map((e) => <ExpertCardView key={e.userId} expert={e} paymentsEnabled={res.data.paymentsEnabled} viewOnly={viewOnly} />)}
              </div>
              {guest ? (
                <GuestJoin total={res.data.total} shown={res.data.items.length} paymentsEnabled={res.data.paymentsEnabled} returnTo={returnTo} />
              ) : (
                <PageNumbers page={page} hrefs={pageHrefs(res.data.total, (n) => directoryHref(query, n))} label="More experts" />
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
