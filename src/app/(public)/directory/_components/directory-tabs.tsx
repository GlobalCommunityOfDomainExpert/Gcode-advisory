import Link from "next/link";
import { MEMBER_TABS, type MemberTab } from "@/server/modules/members/members.types";

export function DirectoryTabs({ active }: { active: MemberTab }) {
  return (
    <nav aria-label="Directory" className="border-border-light mb-4 flex gap-1 overflow-x-auto border-b">
      {MEMBER_TABS.map((t) => (
        <Link
          key={t.key}
          href={t.key === "experts" ? "/directory" : `/directory?tab=${t.key}`}
          aria-current={t.key === active ? "page" : undefined}
          className={`text-body shrink-0 border-b-2 px-3 py-2 font-semibold ${t.key === active ? "border-primary text-primary" : "text-text-secondary hover:text-text-primary border-transparent"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
