import { Bookmark, Users } from "lucide-react";
import { EmptyState, PageNumbers } from "@/components/molecules";
import { PAGE_SIZE, pageHrefs } from "@/lib/paging";
import { membersService } from "@/server/modules/members/members.service";
import type { MemberTab } from "@/server/modules/members/members.types";
import { DirectoryTabs } from "./directory-tabs";
import { MemberCardView } from "./member-card";
import { MemberControls } from "./member-controls";

/** The directory's tabs other than Domain Experts, laid out as that one is. */
export async function MemberDirectory({ viewer, tab, term, page, chosen }: { viewer: string | null; tab: MemberTab; term: string; page: number; chosen: Record<string, string> }) {
  const found = await membersService.list(viewer, tab, term, page - 1, chosen).catch((err: Error) => {
    console.error("[directory:members]", err.message);
    return null;
  });
  if (!found)
    return (
      <>
        <div className="border-border-light bg-surface-light rounded-md border p-4 shadow-sm">
          <DirectoryTabs active={tab} guest={!viewer} />
        </div>
        <EmptyState icon={Users} title="We couldn’t load this list" description="Please refresh the page in a moment." />
      </>
    );
  const href = (n: number) => `/directory?${new URLSearchParams({ tab, ...(term ? { q: term } : {}), ...found.selected, ...(n > 1 ? { page: String(n) } : {}) })}`;
  const filtered = !!term || Object.keys(found.selected).length > 0;

  return (
    <>
      <MemberControls guest={!viewer} key={`${tab}:${term}`} tab={tab} term={term} filters={found.filters} selected={found.selected} total={found.total} />
      {found.items.length === 0 ? (
        <EmptyState
          icon={tab === "bookmarks" ? Bookmark : Users}
          title={filtered ? "No matches" : "Nothing here yet"}
          description={filtered ? "Try removing a filter or searching for something broader." : tab === "bookmarks" ? "Profiles you bookmark show here." : "Published profiles show here."}
        />
      ) : (
        <>
          <div className="grid gap-6 pt-2 pb-6 sm:grid-cols-2 xl:grid-cols-3">
            {found.items.map((m) => (
              <MemberCardView key={m.id} member={m} guest={!viewer} />
            ))}
          </div>
          {found.total > PAGE_SIZE && <PageNumbers page={page} hrefs={pageHrefs(found.total, href)} label="More profiles" />}
        </>
      )}
    </>
  );
}
