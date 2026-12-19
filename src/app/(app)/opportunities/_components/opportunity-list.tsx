"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, MapPin, Wallet } from "lucide-react";
import { Badge, Icon } from "@/components/atoms";
import { Toast } from "@/components/layout";
import { IconTile } from "@/components/molecules";
import { guestAuthHref } from "@/lib/booking/guest";
import { timeAgo } from "@/lib/booking/time";
import { TYPE_LABEL, dayText, payText, placeText } from "@/lib/opportunities/labels";
import type { OpportunitySummary } from "@/server/modules/opportunities/opportunities.schemas";
import { TYPE_ICON } from "./opportunity-detail";
import { OpportunityDialog } from "./opportunity-dialog";

/** The browse cards; a card opens the view-and-apply dialog. `openId` opens one straight away (a shared link). */
export function OpportunityList({ items, openId, guest = false }: { items: OpportunitySummary[]; openId?: number; guest?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(guest ? null : (openId ?? null));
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
                onClick={() => (guest ? router.push(guestAuthHref("sign-in", `/opportunities?open=${o.id}`)) : setOpen(o.id))}
                className="border-border-light bg-surface-light hover:border-border-hover focus-visible:ring-primary group flex h-full w-full flex-col gap-3 rounded-md border p-5 text-left shadow-sm transition-shadow duration-300 hover:shadow-md focus-visible:ring-2 focus-visible:outline-none"
              >
                <div className="flex items-start gap-3">
                  <IconTile icon={TYPE_ICON[o.type]} size="lg" />
                  <div className="min-w-0 flex-1">
                    <h2 className="text-large text-text-primary leading-snug font-bold wrap-break-word">{o.title}</h2>
                    <p className="text-small text-text-secondary truncate">{[o.posterName, o.primaryDomain.name].filter(Boolean).join(" · ")}</p>
                  </div>
                  <Badge tone="primary" size="sm">
                    {TYPE_LABEL[o.type]}
                  </Badge>
                </div>
                <ul className="flex flex-wrap gap-2">
                  {[
                    { icon: MapPin, text: placeText(o) },
                    { icon: Wallet, text: payText(o) },
                    { icon: CalendarDays, text: `Apply by ${dayText(o.applyBy)}` },
                  ].map((m) => (
                    <li key={m.text} className="bg-bg-subtle border-border-light text-small text-text-primary inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium">
                      <Icon icon={m.icon} size="sm" className="text-text-secondary size-3.5!" />
                      {m.text}
                    </li>
                  ))}
                </ul>
                <p className="text-body text-text-secondary line-clamp-2">{o.summary}</p>
                {required.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {required.map((s) => (
                      <li key={s.id} className="bg-primary-light text-primary text-small rounded-sm px-2 py-0.5 font-medium">
                        {s.name}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="border-border-light text-small mt-auto flex w-full items-center justify-between gap-3 border-t pt-3">
                  <span className="text-text-secondary">{o.openedAt ? `Posted ${timeAgo(o.openedAt)}` : ""}</span>
                  <span className="text-primary inline-flex items-center gap-1 font-bold">
                    View details
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </div>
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
