import Link from "next/link";
import { Bookmark } from "lucide-react";
import { MEMBER_TABS, type MemberTab } from "@/server/modules/members/members.types";

const href = (tab: MemberTab) => (tab === "experts" ? "/directory" : `/directory?tab=${tab}`);
const tabClass = (on: boolean) =>
  `focus-visible:ring-primary text-body shrink-0 border-b-2 px-3 py-3 font-semibold focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none ${on ? "border-primary text-primary" : "text-text-secondary hover:text-text-primary border-transparent"}`;

/** The top row of the filter card: a tab per kind of member, and Bookmarks on its own at the far end. */
export function DirectoryTabs({ active, guest = false }: { active: MemberTab; guest?: boolean }) {
  return (
    <nav aria-label="Directory" className="border-border-light -mx-4 -mt-4 flex items-stretch justify-between gap-2 border-b px-2">
      <div className="flex min-w-0 overflow-x-auto">
        {MEMBER_TABS.filter((t) => t.key !== "bookmarks").map((t) => (
          <Link key={t.key} href={href(t.key)} aria-current={t.key === active ? "page" : undefined} className={tabClass(t.key === active)}>
            {t.label}
          </Link>
        ))}
      </div>
      {!guest && (
      <Link
        href={href("bookmarks")}
        aria-label="Bookmarks"
        title="Bookmarks"
        aria-current={active === "bookmarks" ? "page" : undefined}
        className={`${tabClass(active === "bookmarks")} grid place-items-center`}
      >
        <Bookmark className={`size-5 ${active === "bookmarks" ? "fill-current" : ""}`} aria-hidden="true" />
      </Link>
      )}
    </nav>
  );
}
