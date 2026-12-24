import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Link as LinkIcon, Pencil } from "lucide-react";
import { ButtonLink, Progress } from "@/components/atoms";
import { Banner, EmptyState } from "@/components/molecules";
import { AboutText, Chips, ExpList, Intro, RailCard, ReviewsBlock, Section, ServiceList, type ServiceItem } from "@/components/profile-view/kit";
import { PublishControl } from "@/components/profile-view/publish-control";
import { ShareButton } from "@/components/profile-view/share-button";
import { getSession } from "@/lib/server/session";
import { siteUrl } from "@/lib/server/env";
import { loadProfile } from "@/lib/server/profile";
import { backend } from "@/lib/server/backend";
import { attempt } from "@/lib/server/attempt";
import { directoryService } from "@/server/modules/directory/directory.service";
import { DAY_LABEL } from "@/lib/profile/services";
import { fmtDay, fmtTime } from "@/lib/booking/time";
import { DAY_KEYS, ROLE_BY_NAME, ROLE_LABEL, type ProfileDoc, type Service } from "@/lib/profile/types";
import type { ReviewSummary } from "@/lib/booking/types";

export const metadata: Metadata = { title: "My profile" };

const clean = (s: string | undefined) => (s ?? "").trim();

const editTab = (tab: string) => `/profile?tab=${tab}`;

/** A section of the owner's view: its pencil and its "Add" prompt go to the matching tab of the editor. */
function OwnerSection(p: { title: string; has: boolean; tab: string; prompt: string; sub?: string; children: React.ReactNode }) {
  return (
    <Section title={p.title} has={p.has} owner editHref={editTab(p.tab)} prompt={p.prompt} sub={p.sub}>
      {p.children}
    </Section>
  );
}

const ENGAGEMENT: Record<string, string> = { provider: "Service provider", community: "Community member" };

/** "Mon, Wed · 10:00-12:00" from a service's weekly hours. */
function whenText(s: Service): string {
  const on = DAY_KEYS.filter((k) => s.days[k].on);
  if (!on.length) return "No days set";
  const first = s.days[on[0]];
  return `${on.map((k) => DAY_LABEL[k]).join(", ")} · ${first.s}-${first.e}`;
}

const rateText = (s: Service, paymentsEnabled: boolean) => (s.rate === "" || s.rate === "0" ? "Free" : paymentsEnabled ? `₹${s.rate}` : "Paid (coming soon)");

/**
 * My profile (view), laid out like the wireframe's owner view: the photo-forward intro, then a card per section with a pencil
 * and an "Add" prompt where a section is empty, and a rail with the profile status (publish or take down) and the public link.
 * What visitors see is /experts/<slug>. Ratings received show in the intro and a Reviews block. Nothing here that the sprints have not built (no analytics or suggestions).
 */
export default async function ProfileViewPage() {
  const session = await getSession();
  const role = session && ROLE_BY_NAME[session.roleName];
  if (!session || !role) redirect("/sign-in");
  // businesses, institutions and investors have one profile page; its owner can open it before publishing
  if (role !== "expert" && role !== "intern") redirect(`/profiles/${session.userId}`);

  const loaded = await loadProfile({ session, role });
  if (!loaded) return <EmptyState title="We couldn’t load your profile" description="Please refresh the page in a moment." />;

  const doc: ProfileDoc = loaded.profile;
  const f = (k: string) => clean(doc.fields[k]);
  const pct = loaded.completion.pct;
  const complete = pct === 100;
  const name = f("fullName") || "Your name";
  const headline = f("currentTitle");
  const photo = doc.files.photo?.url;
  const publicUrl = doc.publicSlug ? `${await siteUrl()}/experts/${doc.publicSlug}` : null;

  const career = doc.lists.career.filter((c) => clean(c.title));
  const education = doc.lists.education.filter((e) => clean(e.institution));
  const projects = doc.lists.projects.filter((p) => clean(p.title));
  const services = doc.services.filter((s) => clean(s.type));
  const orgs = [career[0]?.org, education[0]?.institution].filter((x): x is string => !!x);

  // The next free time, only for a published expert (the public page already knows it).
  let availability: string | null = null;
  if (role === "expert" && doc.published && doc.publicSlug) {
    const slug = doc.publicSlug;
    const pub = await attempt(() => directoryService.publicProfile(slug), "profile");
    const next = pub.ok ? pub.data.services.map((s) => s.nextSlotAt).filter((x): x is string => !!x).sort()[0] : null;
    if (next) availability = `Next available · ${fmtDay(next)} · ${fmtTime(next)}`;
  }

  // The ratings this person has received (as an expert from bookers, as a booker from experts). Nothing is shown until there is one.
  const reviews = await backend<ReviewSummary>("/bookings/reviews", { token: session.token });
  const received = reviews.ok && reviews.data.count > 0 && reviews.data.average !== undefined ? reviews.data : null;

  const serviceItems: ServiceItem[] = services.map((s, i) => ({
    key: i,
    name: s.type,
    desc: clean(s.contribution) || null,
    duration: s.duration,
    price: rateText(s, doc.paymentsEnabled),
    free: s.rate === "" || s.rate === "0",
    when: whenText(s),
    href: editTab("services"),
    cta: "Edit",
  }));

  const editTabForIntro = role === "expert" ? "expertise" : "profile";
  const actions = (
    <>
      <ButtonLink href={editTab(editTabForIntro)}>
        <Pencil className="size-4" aria-hidden="true" /> Edit profile
      </ButtonLink>
      {role === "expert" && (
        <ButtonLink href="/profile/preview" variant="outline">
          Preview
        </ButtonLink>
      )}
      {doc.published && doc.publicSlug && publicUrl && <ShareButton title={`${name} on GCODE`} url={publicUrl} />}
    </>
  );

  const hiddenBanner = !doc.published ? (
    <Banner tone="warning">
      <span className="flex flex-wrap items-center justify-between gap-3">
        <span>
          <b>Hidden from others.</b> {complete ? "Nobody can see or book this profile until you publish it." : "Finish your profile, then publish it."}
        </span>
      </span>
    </Banner>
  ) : null;

  return (
    <div className="space-y-4 pt-6 pb-8">
      {hiddenBanner}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-5">
          <Intro
            name={name}
            headline={headline || null}
            location={f("location") || null}
            photoUrl={photo}
            roleLabel={ROLE_LABEL[role]}
            availability={availability}
            engagement={role === "expert" && f("engagement") ? ENGAGEMENT[f("engagement")] : null}
            orgs={orgs}
            editHref={editTab(editTabForIntro)}
            rating={received ? { average: received.average as number, count: received.count } : null}
            actions={actions}
          />

          {role === "expert" && (
            <>
              <OwnerSection title="About" has={!!(f("pitch") || f("bio"))} tab="about" prompt="Add a one-line pitch and tell people about your background.">
                <AboutText pitch={f("pitch")} bio={f("bio")} />
              </OwnerSection>
              <OwnerSection
                title="Services"
                has={services.length > 0}
                tab="services"
                prompt={f("engagement") === "community" ? "You joined as a community member, so you can’t be booked." : "Add a service and availability so people can book you."}
              >
                <ServiceList items={serviceItems} />
              </OwnerSection>
            </>
          )}

          {role === "intern" && (
            <>
              <OwnerSection title="About" has={!!(f("pitch") || f("bio"))} tab="profile" prompt="Add a one-line pitch and tell people about yourself.">
                <AboutText pitch={f("pitch")} bio={f("bio")} />
              </OwnerSection>
              <OwnerSection title="Projects" has={projects.length > 0} tab="projects" prompt="Show what you’ve built.">
                <div className="grid gap-4 sm:grid-cols-2">
                  {projects.map((p, i) => (
                    <div key={i} className="bg-bg-subtle border-border-light rounded-md border p-5">
                      <h3 className="text-body text-text-primary font-semibold">{p.title}</h3>
                      {clean(p.desc) && <p className="text-small text-text-secondary mt-1 leading-relaxed">{p.desc}</p>}
                      {clean(p.link) && (
                        <p className="text-small text-primary mt-3 flex items-center gap-1.5 font-medium">
                          <LinkIcon className="size-3.5" aria-hidden="true" />
                          {p.link}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </OwnerSection>
            </>
          )}

          <>
              <OwnerSection title="Experience" has={career.length > 0} tab="journey" prompt={role === "intern" ? "Add internships or jobs." : "Add where you’ve worked."}>
                <ExpList items={career.map((c) => ({ title: c.title, sub: c.org, period: c.period, desc: c.desc }))} />
              </OwnerSection>
              <OwnerSection title="Education" has={education.length > 0} tab="journey" prompt={role === "intern" ? "Add where you study." : "Add where you studied."}>
                <ExpList items={education.map((e) => ({ title: e.institution, sub: e.degree, period: e.period }))} />
              </OwnerSection>
              {role === "expert" && (
                <OwnerSection title="Expertise" has={doc.lists.domains.length > 0} tab="expertise" prompt="Pick your primary domains.">
                  <Chips items={doc.lists.domains} />
                </OwnerSection>
              )}
              <OwnerSection title="Skills & tools" has={doc.lists.skills.length > 0} tab={role === "expert" ? "expertise" : "profile"} prompt="Add skills and tools.">
                <Chips items={doc.lists.skills} />
              </OwnerSection>
          </>
          {received && <ReviewsBlock count={received.count} average={received.average} items={received.items} />}
        </div>

        <aside className="lg:self-stretch">
          <div className="space-y-5 lg:sticky lg:top-4">
            <RailCard title="Profile status">
              <div className="text-small flex items-center justify-between">
                <span className={`${complete ? "text-success" : "text-text-primary"} font-semibold`}>{complete ? "Profile complete" : "Profile completion"}</span>
                <span className="text-text-primary font-bold tabular-nums">{pct}%</span>
              </div>
              <div className="mt-2">
                <Progress value={pct} label="Profile completion" tone={complete ? "success" : "primary"} />
              </div>
              <div className="mt-4">
                {complete ? (
                  <>
                    <p className={`text-small mb-3 font-semibold ${doc.published ? "text-success" : "text-text-secondary"}`}>
                      {doc.published ? `Published: visible in ${role === "expert" ? "Find experts" : "the community"}` : "Not published: hidden from others"}
                    </p>
                    <PublishControl published={doc.published} complete />
                  </>
                ) : (
                  <>
                    <p className="text-small text-text-secondary">Hidden from others until it’s complete and published.</p>
                    <ButtonLink href="/profile" size="sm" className="mt-3 w-full">
                      Continue profile
                    </ButtonLink>
                  </>
                )}
              </div>
            </RailCard>

            {role === "expert" && (
              <RailCard title="Public profile & URL">
                {doc.published && publicUrl ? (
                  <>
                    <p className="text-small text-primary flex items-center gap-2 font-medium">
                      <LinkIcon className="text-text-secondary size-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{publicUrl.replace(/^https?:\/\//, "")}</span>
                    </p>
                    <p className="text-small text-text-secondary mt-2">Anyone can open this link, even without an account.</p>
                  </>
                ) : (
                  <p className="text-small text-text-secondary">Your public link goes live when you publish.</p>
                )}
              </RailCard>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
