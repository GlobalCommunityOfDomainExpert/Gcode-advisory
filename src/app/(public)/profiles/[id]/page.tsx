import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Avatar, Badge } from "@/components/atoms";
import { getSession } from "@/lib/server/session";
import { membersService } from "@/server/modules/members/members.service";
import { MemberActions } from "./member-actions";

export const metadata: Metadata = { title: "Profile" };

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="bg-surface-light ring-primary/10 space-y-3 rounded-lg p-5 shadow-sm ring-1">
    <h2 className="text-large text-text-primary font-bold">{title}</h2>
    {children}
  </section>
);

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/sign-in");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const m = await membersService.profile(session.userId, id).catch(() => null);
  if (!m) notFound();

  return (
    <div className="space-y-4">
      <div className="bg-surface-light ring-primary/10 flex flex-col gap-4 rounded-lg p-5 shadow-sm ring-1 sm:flex-row">
        <Avatar alt={m.name} src={m.imageUrl ?? undefined} size="xl" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-heading text-text-primary font-bold">{m.name}</h1>
            {m.verified && (
              <Badge tone="success" size="sm">
                Verified
              </Badge>
            )}
          </div>
          <p className="text-body text-text-secondary">{[m.title, m.location].filter(Boolean).join(" · ")}</p>
          {m.pitch && <p className="text-body text-text-primary">{m.pitch}</p>}
          {m.expertSlug && (
            <Link href={`/experts/${m.expertSlug}`} className="text-primary text-body font-semibold underline">
              View and book
            </Link>
          )}
          <MemberActions id={m.id} bookmarked={m.bookmarked} contactable={m.contactable} />
        </div>
      </div>

      {m.facts.length > 0 && (
        <Section title="About">
          <dl className="text-body grid gap-3 sm:grid-cols-2">
            {m.facts.map((f) => (
              <div key={f.label}>
                <dt className="text-text-secondary text-small">{f.label}</dt>
                <dd className="text-text-primary whitespace-pre-line break-words">
                  {f.link && /^https?:\/\//.test(f.value) ? (
                    <a href={f.value} target="_blank" rel="noreferrer noopener" className="text-primary underline">
                      {f.value}
                    </a>
                  ) : (
                    f.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
      {m.tags.map((t) => (
        <Section key={t.label} title={t.label}>
          <div className="flex flex-wrap gap-2">
            {t.values.map((v) => (
              <Badge key={v} tone="neutral">
                {v}
              </Badge>
            ))}
          </div>
        </Section>
      ))}
      {m.career.length > 0 && (
        <Section title="Career">
          {m.career.map((c, i) => (
            <p key={i} className="text-body text-text-primary">
              <b>{c.title}</b> {[c.org, c.period].filter(Boolean).join(" · ")}
              <span className="text-text-secondary block">{c.desc}</span>
            </p>
          ))}
        </Section>
      )}
      {m.education.length > 0 && (
        <Section title="Education">
          {m.education.map((e, i) => (
            <p key={i} className="text-body text-text-primary">
              <b>{e.institution}</b> {[e.degree, e.period].filter(Boolean).join(" · ")}
            </p>
          ))}
        </Section>
      )}
      {m.projects.length > 0 && (
        <Section title="Projects">
          {m.projects.map((pr, i) => (
            <p key={i} className="text-body text-text-primary">
              <b>{pr.title}</b>
              <span className="text-text-secondary block">{pr.desc}</span>
              {/^https?:\/\//.test(pr.link) && (
                <a href={pr.link} target="_blank" rel="noreferrer noopener" className="text-primary underline">
                  {pr.link}
                </a>
              )}
            </p>
          ))}
        </Section>
      )}
    </div>
  );
}
