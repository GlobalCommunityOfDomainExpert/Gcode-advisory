"use client";

import { useRouter } from "next/navigation";
import { ChevronDown, Plus } from "lucide-react";
import { Button, Icon } from "@/components/atoms";
import { Dropdown, ToggleGroup } from "@/components/molecules";
import { POST_STATUS_LABEL, TYPE_LABEL } from "@/lib/opportunities/labels";
import { withBase } from "@/lib/base-path";
import { OPPORTUNITY_TYPES, POST_STATUSES, type PostCounts, type PostStatus } from "@/server/modules/opportunities/opportunities.schemas";

export type MineTab = "ALL" | PostStatus;

/** The My Posts status tabs, as the bookings tabs: a count pill on each tab that has anything in it. */
export function MineTabs({ active, counts }: { active: MineTab; counts: PostCounts }) {
  const router = useRouter();
  const all = POST_STATUSES.reduce((n, s) => n + counts[s], 0);
  const tabs: { value: MineTab; label: string; count: number }[] = [
    { value: "ALL", label: "All", count: all },
    ...POST_STATUSES.map((s) => ({ value: s as MineTab, label: POST_STATUS_LABEL[s], count: counts[s] })),
  ];
  return (
    <ToggleGroup
      ariaLabel="Posts by status"
      value={active}
      onChange={(v) => router.push(v === "ALL" ? "/opportunities/mine" : `/opportunities/mine?status=${v}`)}
      options={tabs.map((t) => ({
        value: t.value,
        label: (
          <>
            {t.label}
            {t.count > 0 && (
              <span
                className={`text-small ml-2 rounded-full px-1.5 py-0.5 leading-none font-semibold ${
                  t.value === active ? "bg-secondary-light text-secondary" : "bg-surface-light text-text-secondary"
                }`}
              >
                {t.count}
              </span>
            )}
          </>
        ),
      }))}
    />
  );
}

/** "New post" → Job, Internship or Project. Dropdown renders plain <a> links, so the base path is added here. */
export function NewPostMenu() {
  return (
    <Dropdown
      align="right"
      trigger={
        <Button>
          <Icon icon={Plus} size="sm" /> New post <Icon icon={ChevronDown} size="sm" />
        </Button>
      }
      items={OPPORTUNITY_TYPES.map((t) => ({ label: TYPE_LABEL[t], href: withBase(`/opportunities/mine/new?type=${t}`) }))}
    />
  );
}
