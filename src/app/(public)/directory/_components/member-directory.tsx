import Link from "next/link";
import { Avatar, Badge, Button, Input } from "@/components/atoms";
import { EmptyState } from "@/components/molecules";
import { membersService } from "@/server/modules/members/members.service";
import type { MemberTab } from "@/server/modules/members/members.types";

/** The directory's tabs other than Domain Experts: a searchable list, rendered on the server. */
export async function MemberDirectory({ viewer, tab, term, page }: { viewer: string; tab: MemberTab; term: string; page: number }) {
  const found = await membersService.list(viewer, tab, term, page).catch((err: Error) => {
    console.error("[directory:members]", err.message);
    return null;
  });
  if (!found) return <EmptyState title="We couldn’t load this list" description="Please refresh the page in a moment." />;
  const href = (p: number) => ({ pathname: "/directory", query: { tab, ...(term ? { q: term } : {}), page: p } });

  return (
    <div className="space-y-4">
      {tab !== "bookmarks" && (
        <form className="flex gap-2" action="">
          <input type="hidden" name="tab" value={tab} />
          <Input name="q" defaultValue={term} placeholder="Search by name, place or keyword" aria-label="Search" />
          <Button type="submit">Search</Button>
        </form>
      )}
      {found.items.length === 0 && <EmptyState title="Nothing here yet" description={tab === "bookmarks" ? "Profiles you bookmark show here." : "Published profiles show here."} />}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {found.items.map((m) => (
          <li key={m.id}>
            <Link href={`/profiles/${m.id}`} className="bg-surface-light ring-primary/10 hover:ring-primary/40 block h-full space-y-2 rounded-lg p-4 shadow-sm ring-1">
              <div className="flex items-center gap-3">
                <Avatar alt={m.name} src={m.imageUrl ?? undefined} />
                <div className="min-w-0">
                  <p className="text-body text-text-primary truncate font-bold">{m.name}</p>
                  <p className="text-small text-text-secondary truncate">{[m.title, m.location].filter(Boolean).join(" · ")}</p>
                </div>
              </div>
              {m.verified && (
                <Badge tone="success" size="sm">
                  Verified
                </Badge>
              )}
              <p className="text-small text-text-secondary line-clamp-3">{m.pitch}</p>
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex justify-between">
        {page > 0 ? <Link className="text-primary font-semibold" href={href(page - 1)}>Previous</Link> : <span />}
        {found.hasMore && <Link className="text-primary font-semibold" href={href(page + 1)}>Next</Link>}
      </div>
    </div>
  );
}
