import type { ReactNode } from "react";
import { Briefcase, CalendarDays, Check, Clock, FolderKanban, GraduationCap, MapPin, Wallet } from "lucide-react";
import { Badge, Icon } from "@/components/atoms";
import { IconTile } from "@/components/molecules";
import {
  EDUCATION_LABEL,
  ENGAGEMENT_LABEL,
  EXPERIENCE_LABEL,
  START_LABEL,
  TYPE_LABEL,
  dayText,
  payText,
  placeText,
} from "@/lib/opportunities/labels";
import type { OpportunityDetail, OpportunitySummary } from "@/server/modules/opportunities/opportunities.schemas";

export const TYPE_ICON = { JOB: Briefcase, INTERNSHIP: GraduationCap, PROJECT: FolderKanban };

// Read-only views of a post, shared by the browse dialog (client) and the review page (server). Plain text only:
// everything is rendered as React text, so nothing a poster types can become markup.

function Chips({ label, items }: { label: string; items: { id: number; name: string; tag?: string }[] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <p className="text-small text-text-secondary font-semibold">{label}</p>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((i) => (
          <li key={i.id} className="border-border-light bg-bg-light text-small text-text-primary rounded-full border px-2.5 py-0.5">
            {i.name}
            {i.tag && <span className="text-text-secondary"> · {i.tag}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function List({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <Block title={label}>
      <ul className="space-y-2">
        {items.map((t, i) => (
          <li key={i} className="text-body text-text-primary flex items-start gap-2.5">
            <Icon icon={Check} size="sm" className="text-success mt-1 size-4! shrink-0" />
            <span className="min-w-0 wrap-break-word">{t}</span>
          </li>
        ))}
      </ul>
    </Block>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-border-light space-y-3 border-t pt-5">
      <h3 className="text-body text-text-primary font-bold">{title}</h3>
      {children}
    </section>
  );
}

/** The one-line facts under a title. */
export function SummaryLine({ o }: { o: OpportunitySummary }) {
  return (
    <p className="text-small text-text-secondary">
      {TYPE_LABEL[o.type]} · {o.primaryDomain.name} · {placeText(o)} · {payText(o)}
    </p>
  );
}

/** The whole post. `withTitle` where nothing above already names it. */
export function OpportunityDetailView({ o, withTitle = false }: { o: OpportunityDetail; withTitle?: boolean }) {
  const required = o.skills.filter((s) => s.importance === "REQUIRED");
  const preferred = o.skills.filter((s) => s.importance === "PREFERRED");
  const main = [
    { icon: Wallet, label: "Pay", value: payText(o) },
    { icon: MapPin, label: "Where", value: placeText(o) },
    { icon: Clock, label: "Commitment", value: `${ENGAGEMENT_LABEL[o.engagement]}${o.hoursPerWeek ? `, ${o.hoursPerWeek} h/week` : ""}` },
    { icon: CalendarDays, label: "Apply by", value: dayText(o.applyBy) },
  ];
  const more = [
    { label: "Duration", value: o.durationMonths ? `${o.durationMonths} month${o.durationMonths === 1 ? "" : "s"}` : "Ongoing" },
    { label: "Starts", value: o.startType === "ON_DATE" && o.startDate ? dayText(o.startDate) : START_LABEL[o.startType] },
    { label: "Openings", value: String(o.positions) },
    { label: "Experience", value: EXPERIENCE_LABEL[o.experienceLevel] },
    { label: "Education", value: EDUCATION_LABEL[o.minEducation] },
  ];
  return (
    <div className="space-y-5">
      <div className="flex items-start gap-4">
        <IconTile icon={TYPE_ICON[o.type]} size="lg" />
        <div className="min-w-0 flex-1">
          {withTitle && <h2 className="text-heading text-text-primary font-extrabold tracking-tight wrap-break-word">{o.title}</h2>}
          <p className="text-body text-text-primary font-semibold">{o.posterName}</p>
          <p className="text-small text-text-secondary">{o.primaryDomain.name}</p>
        </div>
        <Badge tone="primary" size="sm">
          {TYPE_LABEL[o.type]}
        </Badge>
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {main.map((f) => (
          <div key={f.label} className="bg-bg-subtle border-border-light rounded-md border p-3">
            <dt className="text-small text-text-secondary flex items-center gap-1.5">
              <Icon icon={f.icon} size="sm" className="size-3.5!" />
              {f.label}
            </dt>
            <dd className="text-body text-text-primary mt-1 font-bold wrap-break-word">{f.value}</dd>
          </div>
        ))}
      </dl>
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        {more.map((f) => (
          <div key={f.label}>
            <dt className="text-small text-text-secondary">{f.label}</dt>
            <dd className="text-body text-text-primary font-medium">{f.value}</dd>
          </div>
        ))}
      </dl>

      <Block title="About this opportunity">
        <p className="text-body text-text-primary whitespace-pre-line wrap-break-word">{o.summary}</p>
      </Block>
      <List label="What you’ll do" items={o.responsibilities} />
      <List label="What you need" items={o.requirements} />
      <List label="Good to have" items={o.niceToHave} />
      {required.length + preferred.length > 0 && (
        <Block title="Skills">
          <Chips label="Required" items={required} />
          <Chips label="Nice to have" items={preferred} />
        </Block>
      )}
      {o.domains.length + o.studyFields.length + o.languages.length + o.perks.length > 0 && (
        <Block title="More">
          <Chips label="Perks" items={o.perks} />
          <Chips label="Also in" items={o.domains} />
          <Chips label="Fields of study" items={o.studyFields} />
          <Chips label="Languages" items={o.languages} />
        </Block>
      )}
    </div>
  );
}
