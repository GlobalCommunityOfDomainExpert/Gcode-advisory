import { Badge } from "@/components/atoms";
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

// Read-only views of a post, shared by the browse dialog (client) and the review page (server). Plain text only:
// everything is rendered as React text, so nothing a poster types can become markup.

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-small text-text-secondary">{label}</dt>
      <dd className="text-body text-text-primary font-medium">{value}</dd>
    </div>
  );
}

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
    <div className="space-y-1.5">
      <p className="text-small text-text-secondary font-semibold">{label}</p>
      <ul className="text-body text-text-primary list-disc space-y-1 pl-5">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

/** The one-line facts under a card's title. */
export function SummaryLine({ o }: { o: OpportunitySummary }) {
  return (
    <p className="text-small text-text-secondary">
      {TYPE_LABEL[o.type]} · {o.primaryDomain.name} · {placeText(o)} · {payText(o)}
    </p>
  );
}

export function OpportunityDetailView({ o }: { o: OpportunityDetail }) {
  const required = o.skills.filter((s) => s.importance === "REQUIRED");
  const preferred = o.skills.filter((s) => s.importance === "PREFERRED");
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="primary" size="sm">
          {TYPE_LABEL[o.type]}
        </Badge>
        <span className="text-small text-text-secondary">
          {o.posterName} · {o.primaryDomain.name}
        </span>
      </div>
      <p className="text-body text-text-primary whitespace-pre-line">{o.summary}</p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
        <Fact label="Pay" value={payText(o)} />
        <Fact label="Where" value={placeText(o)} />
        <Fact label="Commitment" value={`${ENGAGEMENT_LABEL[o.engagement]}${o.hoursPerWeek ? `, ${o.hoursPerWeek} h/week` : ""}`} />
        <Fact label="Duration" value={o.durationMonths ? `${o.durationMonths} month${o.durationMonths === 1 ? "" : "s"}` : "Ongoing"} />
        <Fact label="Starts" value={o.startType === "ON_DATE" && o.startDate ? dayText(o.startDate) : START_LABEL[o.startType]} />
        <Fact label="Apply by" value={dayText(o.applyBy)} />
        <Fact label="Openings" value={String(o.positions)} />
        <Fact label="Experience" value={EXPERIENCE_LABEL[o.experienceLevel]} />
        <Fact label="Education" value={EDUCATION_LABEL[o.minEducation]} />
      </dl>
      <Chips label="Required skills" items={required} />
      <Chips label="Nice-to-have skills" items={preferred} />
      <List label="What you’ll do" items={o.responsibilities} />
      <List label="What you need" items={o.requirements} />
      <List label="Good to have" items={o.niceToHave} />
      <Chips label="Also in" items={o.domains} />
      <Chips label="Fields of study" items={o.studyFields} />
      <Chips label="Languages" items={o.languages} />
      <Chips label="Perks" items={o.perks} />
    </div>
  );
}
