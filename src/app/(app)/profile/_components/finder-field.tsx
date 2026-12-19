"use client";

import { useEffect, useId, useState } from "react";
import { Input } from "@/components/atoms";
import { FormField } from "@/components/molecules";
import { v1Request } from "@/lib/api/client";
import type { OrganisationMatch } from "@/server/modules/lookups/organisations";

/** A company or college box that suggests matches while typing. A name that is not listed stays as typed. */
export function FinderField({ id, kind, label, value, onChange, placeholder, required }: { id: string; kind: "company" | "school"; label: string; value: string; onChange: (v: string) => void; placeholder?: string; required?: boolean }) {
  const [found, setFound] = useState<OrganisationMatch[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const q = value.trim();

  useEffect(() => {
    if (!open || q.length < 2) return;
    let stale = false;
    const timer = setTimeout(() => {
      v1Request<{ matches: OrganisationMatch[] }>("/lookups/organisations", { query: { kind, q } })
        .then((d) => !stale && setFound(d.matches))
        .catch(() => !stale && setFound([])); // no suggestions: the typed name is still accepted
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [kind, q, open]);

  const rows = open && q.length >= 2 ? found : [];
  const choose = (name: string) => {
    onChange(name);
    setOpen(false);
    setActive(-1);
  };

  return (
    <FormField label={label} htmlFor={id} required={required}>
      <div className="relative">
        <Input
          id={id}
          role="combobox"
          aria-required={required}
          aria-expanded={rows.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          maxLength={150}
          placeholder={placeholder}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && rows.length) {
              e.preventDefault();
              setActive((i) => (i + 1) % rows.length);
            } else if (e.key === "ArrowUp" && rows.length) {
              e.preventDefault();
              setActive((i) => (i <= 0 ? rows.length - 1 : i - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (rows[active]) choose(rows[active].name);
              else setOpen(false);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        {rows.length > 0 && (
          <ul id={listId} role="listbox" className="bg-surface-light border-border-light absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-md border py-1 shadow-md">
            {rows.map((m, i) => (
              <li
                key={`${m.name}-${m.detail}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(m.name);
                }}
                onMouseEnter={() => setActive(i)}
                className={`text-small flex cursor-pointer items-center gap-2 px-3 py-2 ${i === active ? "bg-bg-light" : ""}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- a third-party logo of unknown size */}
                {m.logo && <img src={m.logo} alt="" className="size-6 rounded-sm object-contain" />}
                <span className="text-text-primary">{m.name}</span>
                <span className="text-text-secondary ml-auto truncate">{m.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </FormField>
  );
}
