import Link from "next/link";
import { CalendarCheck, Lock } from "lucide-react";
import type { ReactNode } from "react";
import { Button, ButtonLink } from "@/components/atoms";
import { AboutText, BookCard, Chips, ExpList, Intro, RailCard, ReviewsBlock, Section, ServiceList, type ServiceItem } from "@/components/profile-view/kit";
import { ShareButton } from "@/components/profile-view/share-button";
import { fmtDay, fmtTime, rupees } from "@/lib/booking/time";
import type { PublicExpert } from "@/lib/booking/types";

const ENGAGEMENT = { PROVIDER: "Service provider", COMMUNITY: "Community member" } as const;

/**
 * An expert's public page, laid out like the wireframe's visitor profile: the one layout behind /experts/<slug> and the owner's
 * "Preview" before publishing. In preview nothing can be booked or shared, the buttons are inert, and `banner` (the preview bar)
 * sits on top. Sections with nothing in them are hidden.
 */
export function ExpertPublicView({
  e,
  session,
  preview = false,
  banner,
  rescue,
  signInHref = "/sign-in",
  signUpHref = "/sign-up",
  bookSignInHref,
  guest = false,
  lockedRoles = [],
  viewOnly = false,
}: {
  /** A browse-only (admin) account: everything is shown, nothing can be booked. */
  viewOnly?: boolean;
  /** Where "Sign in" and "Create an account" lead (the guest preview brings people back to this expert). */
  signInHref?: string;
  signUpHref?: string;
  /** Sign-in from a Book button, when it should carry the booking (and the service) through. Falls back to `signInHref`. */
  bookSignInHref?: (service?: string) => string;
  /** Guest preview only: recent roles the database held back. Each shows as a locked row at the top of Experience. */
  lockedRoles?: { since?: string }[];
  /** The signed-out preview: no organisations beside the name (the current one is held back) and nothing can be shared. */
  guest?: boolean;
  e: PublicExpert;
  session: { userId: string } | null;
  preview?: boolean;
  banner?: ReactNode;
  /** A paid session of the viewer's is waiting to be kept: this service is that session, so its button carries on with it (no new booking, nothing to pay). */
  rescue?: { serviceId: number; href: string };
}) {
  const mine = !preview && session?.userId === e.userId;
  const free = !e.paymentsEnabled;
  const canBook = e.bookable && e.services.length > 0 && !mine;
  const next = e.services.map((s) => s.nextSlotAt).filter((x): x is string => !!x).sort()[0] ?? null;
  const nextLabel = next ? `${fmtDay(next)} · ${fmtTime(next)}` : null;
  const from = e.services.length ? Math.min(...e.services.map((s) => s.priceMinor)) : 0;
  const bookHref = preview ? "/profile/preview" : session ? `/book/${e.userId}` : (bookSignInHref?.() ?? signInHref);
  const priceText = (minor: number) => (minor === 0 ? "Free" : rupees(minor));
  const duration = (m: number) => (m === 60 ? "1 hr" : `${m} min`);

  const services: ServiceItem[] = e.services.map((s) => ({
    key: s.id,
    name: s.title,
    desc: s.description,
    duration: duration(s.durationMin),
    price: priceText(s.priceMinor),
    free: s.priceMinor === 0,
    next: rescue?.serviceId === s.id ? "Your payment is safe. Nothing to pay." : s.nextSlotAt ? `Next: ${fmtDay(s.nextSlotAt)} · ${fmtTime(s.nextSlotAt)}` : null,
    href: viewOnly ? undefined : rescue?.serviceId === s.id ? rescue.href : preview ? "/profile/preview" : session ? `/book/${e.userId}?service=${s.id}` : (bookSignInHref?.(s.title) ?? signInHref),
    cta: rescue?.serviceId === s.id ? "Continue" : preview || session ? "Book" : "Sign in",
  }));

  const bookButton = preview ? (
    <Button disabled>
      <CalendarCheck className="size-4" aria-hidden="true" /> Book a session
    </Button>
  ) : (
    <ButtonLink href={bookHref} className="w-full">
      <CalendarCheck className="size-4" aria-hidden="true" /> {session ? "Book a session" : "Sign in to book"}
    </ButtonLink>
  );

  const actions = preview ? (
    bookButton
  ) : mine ? (
    <>
      <ButtonLink href="/profile/view">Back to my profile</ButtonLink>
      <ShareButton title={`${e.name} on GCODE`} />
    </>
  ) : (
    <>
      {viewOnly ? null : canBook ? (
        <ButtonLink href={bookHref}>
          <CalendarCheck className="size-4" aria-hidden="true" /> {session ? "Book a session" : "Sign in to book"}
        </ButtonLink>
      ) : (
        <span className="bg-bg-light text-text-secondary text-small rounded-sm px-4 py-2.5 font-bold">Not accepting bookings</span>
      )}
      {!guest && <ShareButton title={`${e.name} on GCODE`} />}
    </>
  );

  const orgs = guest ? [] : [e.career[0]?.org, e.education[0]?.institution].filter((x): x is string => !!x);
  const none = { owner: false, editHref: "" } as const;

  return (
    <div className="space-y-4 pt-6 pb-8">
      {banner}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0 space-y-5">
          <Intro
            name={e.name}
            headline={e.headline}
            location={e.location}
            photoUrl={e.photoUrl}
            roleLabel="Domain Expert"
            availability={e.status === "BOOKABLE" && nextLabel ? `Next available · ${nextLabel}` : null}
            engagement={e.engagement ? ENGAGEMENT[e.engagement] : null}   // while payments are off, every session is free
            orgs={orgs}
            rating={e.rating}
            actions={actions}
          />
          <Section title="About" has={!!(e.pitch || e.bio)} prompt="" {...none}>
            <AboutText pitch={e.pitch} bio={e.bio} />
          </Section>
          <Section
            title="Services"
            has={services.length > 0}
            prompt=""
            sub={canBook && !viewOnly ? (free ? "Pick a slot and send a request. The expert has 24 hours to accept." : "Pick a slot and send a request. You pay only after the expert accepts.") : undefined}
            {...none}
          >
            <ServiceList items={services} />
          </Section>
          <Section title="Experience" has={e.career.length > 0 || lockedRoles.length > 0} prompt="" {...none}>
            {lockedRoles.length > 0 && (
              <ul className="mb-4 space-y-3">
                {lockedRoles.map((r, i) => (
                  <li key={i} className="bg-bg-light border-border-light flex flex-wrap items-center justify-between gap-3 rounded-sm border p-4">
                    <div className="flex items-center gap-3">
                      <Lock className="text-primary size-4 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-body text-text-primary font-bold">{i === 0 ? "Recent role" : "Another recent role"}</p>
                        <p className="text-small text-text-secondary">
                          {r.since ? `From ${r.since} · ` : ""}Sign in to see the title and company
                        </p>
                      </div>
                    </div>
                    <ButtonLink href={signInHref} variant="outline" size="sm">
                      Sign in
                    </ButtonLink>
                  </li>
                ))}
              </ul>
            )}
            <ExpList items={e.career.map((c) => ({ title: c.title, sub: c.org, period: c.period, desc: c.desc }))} />
          </Section>
          <Section title="Education" has={e.education.length > 0} prompt="" {...none}>
            <ExpList items={e.education.map((x) => ({ title: x.institution, sub: x.degree, period: x.period }))} />
          </Section>
          <Section title="Expertise" has={e.domains.length > 0} prompt="" {...none}>
            <Chips items={e.domains} />
          </Section>
          <Section title="Skills & tools" has={e.skills.length > 0} prompt="" {...none}>
            <Chips items={e.skills} />
          </Section>
          {e.rating && e.reviews && <ReviewsBlock count={e.rating.count} average={e.rating.average} items={e.reviews} />}
        </div>

        <aside className="lg:self-stretch">
          <div className="space-y-5 lg:sticky lg:top-4">
            {viewOnly ? (
              <RailCard title="Admin view">
                <p className="text-small text-text-secondary">Admin accounts can browse profiles but can’t book sessions.</p>
                <ButtonLink href="/directory" variant="outline" size="sm" className="mt-4">
                  Back to experts
                </ButtonLink>
              </RailCard>
            ) : canBook ? (
              <BookCard
                price={priceText(from)}
                free={free}
                next={nextLabel}
                rows={services.map((s) => ({ key: s.key, name: s.name, detail: s.duration, price: s.price, href: s.href ?? bookHref }))}
                cta={bookButton}
                note={
                  <>
                    {free ? "The expert has 24 hours to accept your request." : "You pay only after the expert accepts your request."}
                    {!session && !preview && (
                      <>
                        {" "}
                        New here?{" "}
                        <Link href={signUpHref} className="text-primary font-semibold underline underline-offset-2">
                          Create an account
                        </Link>
                        .
                      </>
                    )}
                  </>
                }
              />
            ) : (
              <RailCard title={mine ? "Your public profile" : e.status === "COMMUNITY" ? "Community member" : "Not bookable yet"}>
                <p className="text-small text-text-secondary">
                  {mine
                    ? "This is how visitors see your profile."
                    : e.status === "COMMUNITY"
                      ? `${e.name} shares knowledge with the community and isn’t offering sessions.`
                      : e.status === "PAID_SOON"
                        ? `${e.name} offers paid sessions, which open soon.`
                        : `${e.name} hasn’t set up availability yet.`}
                </p>
                {!mine && (
                  <ButtonLink href="/directory" variant="outline" size="sm" className="mt-4">
                    Find another expert
                  </ButtonLink>
                )}
              </RailCard>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
