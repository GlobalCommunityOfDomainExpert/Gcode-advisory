"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, X } from "lucide-react";
import { Icon } from "@/components/atoms";
import { SearchBar } from "@/components/molecules";
import { browseHref, type BrowseParams } from "@/lib/opportunities/browse-query";
import { COMP_LABEL, EXPERIENCE_LABEL, TYPE_LABEL, WORK_MODE_LABEL } from "@/lib/opportunities/labels";
import type { OpportunityFormLookups } from "@/server/modules/opportunities/opportunities.schemas";

// The filter card and result toolbar, styled like the directory's (directory-controls.tsx). Every control only changes
// the address; the server renders the list.

const chip = "text-small inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium transition-colors";
const chipOn = "border-secondary bg-secondary text-white";
const chipOff = "border-border-light bg-surface-light text-text-primary hover:bg-bg-light";

function PillSelect({ label, value, options, allLabel, onChange }: { label: string; value: string; options: { value: string; label: string }[]; allLabel: string; onChange: (v: string) => void }) {
  const shown = options.find((o) => o.value === value)?.label ?? value;
  return (
    <label className="focus-within:ring-primary relative inline-flex rounded-full focus-within:ring-2 focus-within:ring-offset-2">
      <span className={`pointer-events-none ${chip} ${value ? chipOn : chipOff}`}>
        {value ? (
          <>
            {label}:<span className="font-semibold">{shown}</span>
          </>
        ) : (
          label
        )}
        <Icon icon={ChevronDown} size="sm" className="size-4!" />
      </span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

const fromRecord = (r: Record<string, string>) => Object.entries(r).map(([value, label]) => ({ value, label }));

export function BrowseControls({ params, lookups, total }: { params: BrowseParams; lookups: OpportunityFormLookups; total: number }) {
  const router = useRouter();
  const [term, setTerm] = useState(params.q);
  const go = (next: Partial<BrowseParams>) => router.push(browseHref({ ...params, ...next }), { scroll: false });

  const domains = lookups.domains.map((d) => ({ value: String(d.id), label: d.name }));
  const cities = lookups.cities.map((c) => ({ value: String(c.id), label: c.name }));
  const filters: { key: keyof BrowseParams; label: string; allLabel: string; options: { value: string; label: string }[] }[] = [
    { key: "type", label: "Type", allLabel: "All types", options: fromRecord(TYPE_LABEL) },
    { key: "workMode", label: "Work mode", allLabel: "Any mode", options: fromRecord(WORK_MODE_LABEL) },
    { key: "domainId", label: "Domain", allLabel: "All domains", options: domains },
    { key: "cityId", label: "City", allLabel: "All cities", options: cities },
    { key: "experienceLevel", label: "Experience", allLabel: "Any experience", options: fromRecord(EXPERIENCE_LABEL) },
    { key: "compType", label: "Pay", allLabel: "Any pay", options: fromRecord(COMP_LABEL) },
  ];
  const applied = filters.filter((f) => params[f.key]);
  const anyFilter = applied.length > 0 || !!params.q;

  return (
    <>
      <div className="border-border-light bg-surface-light space-y-4 rounded-md border p-4 shadow-sm">
        <SearchBar className="max-w-none" value={term} onChange={setTerm} onSubmit={(v) => go({ q: v.trim().slice(0, 60) })} placeholder="Search opportunities by title" />
        <div className="flex flex-wrap gap-2">
          {filters.map((f) => (
            <PillSelect key={f.key} label={f.label} value={params[f.key]} allLabel={f.allLabel} options={f.options} onChange={(v) => go({ [f.key]: v })} />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 py-3">
        <p role="status" className="text-body text-text-primary mr-1 font-semibold">
          {total} {total === 1 ? "opportunity" : "opportunities"}
        </p>
        {applied.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => go({ [f.key]: "" })}
            aria-label={`Remove filter ${f.label}`}
            className="border-border-light bg-surface-light text-text-primary text-small hover:bg-bg-light focus-visible:ring-primary inline-flex items-center gap-1.5 rounded-full border py-1 pr-2 pl-3 font-medium focus-visible:ring-2 focus-visible:outline-none"
          >
            {f.options.find((o) => o.value === params[f.key])?.label ?? params[f.key]}
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ))}
        {anyFilter && (
          <button
            type="button"
            onClick={() => {
              setTerm("");
              router.push("/opportunities", { scroll: false });
            }}
            className="text-small text-text-secondary hover:text-text-primary focus-visible:ring-primary rounded-sm font-medium underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            Clear all
          </button>
        )}
      </div>
    </>
  );
}
