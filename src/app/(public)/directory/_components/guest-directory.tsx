import { ButtonLink } from "@/components/atoms";
import { GUEST_SIGN_IN } from "@/lib/booking/guest";

/** The strip above the filters for a signed-out visitor: what they are looking at, and the way in. */
export function GuestBanner({ total, bookable }: { total: number; bookable: number }) {
  return (
    <div className="bg-surface-light border-border-light mb-6 flex flex-wrap items-center justify-between gap-4 rounded-md border p-5 shadow-sm">
      <p className="text-body text-text-primary">
        <span className="font-bold">{total} experts</span> match{bookable > 0 ? `, ${bookable} open to book` : ""}. Preview any profile, then sign in to see names, full profiles and book a session.
      </p>
      <div className="flex gap-3">
        <ButtonLink href={GUEST_SIGN_IN} size="sm">
          Sign in
        </ButtonLink>
        <ButtonLink href="/sign-up" variant="secondary" size="sm">
          Register
        </ButtonLink>
      </div>
    </div>
  );
}

/** Under the last page a guest can reach: the rest of the list is for signed-in people. */
export function GuestMore({ total }: { total: number }) {
  return (
    <div className="pb-10 text-center">
      <ButtonLink href={GUEST_SIGN_IN} variant="secondary">
        Sign in to see all {total} experts
      </ButtonLink>
    </div>
  );
}
