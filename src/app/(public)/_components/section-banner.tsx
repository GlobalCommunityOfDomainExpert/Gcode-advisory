import type { ReactNode } from "react";
import { ArrowRight, type LucideIcon } from "lucide-react";
import { SectionLabel } from "@/components/atoms";
import { IconTile } from "@/components/molecules";

export interface SectionBannerProps {
  icon: LucideIcon;
  eyebrow: string;
  title: string;
  text: string;
  /** That audience's page on the main site, outside this app: a full page load, not a route here. */
  more?: { href: string; label: string };
  /** A button of the page's own, on the right. */
  action?: ReactNode;
}

/** The heading of the directory and opportunities, signed in or out: what is listed, in a sentence, with the way to read more beside it. */
export function SectionBanner({ icon, eyebrow, title, text, more, action }: SectionBannerProps) {
  return (
    <header className="bg-surface-light border-border-light relative isolate mt-6 mb-5 flex flex-col gap-5 overflow-hidden rounded-lg border p-6 shadow-sm sm:flex-row sm:items-center sm:p-7">
      <span aria-hidden="true" className="bg-secondary absolute inset-y-0 left-0 w-1" />
      <span aria-hidden="true" className="bg-secondary/6 pointer-events-none absolute -top-24 right-10 -z-10 size-72 rounded-full blur-3xl" />
      <div className="hidden shrink-0 sm:block">
        <IconTile icon={icon} tone="primary" size="lg" />
      </div>
      <div className="min-w-0 flex-1">
        <SectionLabel>{eyebrow}</SectionLabel>
        <h1 className="text-display text-primary mt-1 leading-tight font-extrabold tracking-tight">{title}</h1>
        <p className="text-body text-text-secondary mt-1">{text}</p>
      </div>
      {more && (
        <a
          href={more.href}
          className="border-border-hover text-primary text-body hover:bg-primary focus-visible:ring-primary group inline-flex shrink-0 items-center gap-2 self-start rounded-full border px-5 py-2.5 font-semibold transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none sm:self-center"
        >
          {more.label}
          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </a>
      )}
      {action && <div className="shrink-0 self-start sm:self-center">{action}</div>}
    </header>
  );
}
