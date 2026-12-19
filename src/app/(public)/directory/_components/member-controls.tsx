"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { SearchBar } from "@/components/molecules";
import type { MemberFilter } from "@/server/modules/members/members.filters";
import type { MemberTab } from "@/server/modules/members/members.types";
import { guestAuthHref } from "@/lib/booking/guest";
import { PillSelect } from "./directory-controls";
import { DirectoryTabs } from "./directory-tabs";

const SEARCH: Record<MemberTab, string> = {
  experts: "Search experts",
  students: "Search students by name, skill or college",
  businesses: "Search businesses by name, industry or place",
  institutions: "Search institutions by name or place",
  investors: "Search investors by name, focus or place",
  bookmarks: "Search your bookmarks",
};

/** The same filter card and results line the experts tab has; only the filters differ. Every control just changes the address. */
export function MemberControls({ tab, term, filters, selected, total, guest = false }: { guest?: boolean; tab: MemberTab; term: string; filters: MemberFilter[]; selected: Record<string, string>; total: number }) {
  const router = useRouter();
  const [text, setText] = useState(term);
  const go = (q: string, chosen: Record<string, string>) => {
    const params = new URLSearchParams({ tab, ...(q ? { q } : {}) });
    for (const [key, value] of Object.entries(chosen)) if (value) params.set(key, value);
    router.push(`/directory?${params}`, { scroll: false });
  };
  const applied = Object.entries(selected);

  return (
    <>
      <div className="border-border-light bg-surface-light space-y-4 rounded-md border p-4 shadow-sm">
        <DirectoryTabs active={tab} guest={guest} />
        <SearchBar className="max-w-none" value={text} onChange={setText} onSubmit={(v) => (guest ? router.push(guestAuthHref("sign-in", `/directory?tab=${tab}`)) : go(v.trim().slice(0, 60), selected))} placeholder={SEARCH[tab]} />
        <div className="flex flex-wrap gap-2">
          {filters.map((f) => (
            <PillSelect
              key={f.key}
              label={f.label}
              value={selected[f.key] ?? ""}
              allLabel={`${f.label}: all`}
              options={f.options.map((o) => ({ value: o, label: o }))}
              onChange={(v) => go(term, { ...selected, [f.key]: v })}
            />
          ))}
        </div>
      </div>

      <div className="bg-page/95 sticky top-0 z-20 -mx-4 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-body text-text-primary mr-1 font-semibold">
            {total} {total === 1 ? "profile" : "profiles"}
          </p>
          {applied.map(([key, value]) => (
            <button
              key={key}
              type="button"
              onClick={() => go(term, { ...selected, [key]: "" })}
              aria-label={`Remove filter ${value}`}
              className="border-border-light bg-surface-light text-text-primary text-small hover:bg-bg-light focus-visible:ring-primary inline-flex items-center gap-1.5 rounded-full border py-1 pr-2 pl-3 font-medium focus-visible:ring-2 focus-visible:outline-none"
            >
              {value}
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ))}
          {(applied.length > 0 || !!term) && (
            <button
              type="button"
              onClick={() => {
                setText("");
                go("", {});
              }}
              className="text-small text-text-secondary hover:text-text-primary focus-visible:ring-primary rounded-sm font-medium underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              Clear all
            </button>
          )}
        </div>
      </div>
    </>
  );
}
