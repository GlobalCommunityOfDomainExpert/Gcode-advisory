"use client";

import { useState } from "react";
import { Clock } from "lucide-react";
import { Badge, Icon } from "@/components/atoms";
import { Toast } from "@/components/layout";
import { timeAgo } from "@/lib/booking/time";
import { TYPE_LABEL, dayText } from "@/lib/opportunities/labels";
import type { OpportunitySummary } from "@/server/modules/opportunities/opportunities.schemas";
import { SummaryLine } from "./opportunity-detail";
import { OpportunityDialog } from "./opportunity-dialog";

/** The browse cards; a card opens the view-and-apply dialog. `openId` opens one straight away (a shared link). */
export function OpportunityList({ items, openId }: { items: OpportunitySummary[]; openId?: number }) {
  const [open, setOpen] = useState<number | null>(openId ?? null);
  const [toast, setToast] = useState<string | null>(null);

  return (
    <>
      <ul className="grid gap-4 md:grid-cols-2">
        {items.map((o) => {
          const required = o.skills.filter((s) => s.importance === "REQUIRED").slice(0, 4);
          return (
            <li key={o.id}>
              <button
                type="button"
                onClick={() => setOpen(o.id)}
                className="border-border-light bg-surface-light hover:border-border-hover focus-visible:ring-primary flex h-full w-full flex-col gap-3 rounded-md border p-5 text-left shadow-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-large text-text-primary font-semibold">{o.title}</h2>
                  <Badge tone="primary" size="sm">
                    {TYPE_LABEL[o.type]}
                  </Badge>
                </div>
                <SummaryLine o={o} />
                <p className="text-body text-text-secondary line-clamp-2">{o.summary}</p>
                {required.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {required.map((s) => (
                      <li key={s.id} className="border-border-light bg-bg-light text-small text-text-primary rounded-full border px-2.5 py-0.5">
                        {s.name}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-small text-text-secondary mt-auto flex items-center gap-1.5">
                  <Icon icon={Clock} size="sm" className="size-4!" />
                  Apply by {dayText(o.applyBy)} · {o.posterName}
                  {o.openedAt && ` · posted ${timeAgo(o.openedAt)}`}
                </p>
              </button>
            </li>
          );
        })}
      </ul>
      {open !== null && (
        <OpportunityDialog
          id={open}
          onClose={() => setOpen(null)}
          onApplied={(title) => setToast(`Application sent for “${title}”. The poster can now see the details you shared.`)}
        />
      )}
      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}
    </>
  );
}
