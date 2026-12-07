import Link from "next/link";
import { ButtonLink } from "@/components/atoms";
import { ExpertPublicView } from "@/components/profile-view/expert-public-view";
import { guestAsPublic, guestReturnHref } from "@/lib/booking/guest";
import type { GuestExpertProfile } from "@/lib/booking/types";

/**
 * What a signed-out visitor sees of one expert: the real profile page, drawn by the same component. The recent role is a locked row
 * (the database never sent it), review text is not sent, and every sign-in link comes back to this expert.
 */
export function GuestProfile({ expert }: { expert: GuestExpertProfile }) {
  const signIn = guestReturnHref("sign-in", expert.ref);
  const signUp = guestReturnHref("sign-up", expert.ref);
  const view = guestAsPublic(expert);
  const first = view.name.split(" ")[0];

  return (
    <div className="pb-16">
      <ExpertPublicView e={view} session={null} signInHref={signIn} signUpHref={signUp} bookSignInHref={(service) => guestReturnHref("sign-in", expert.ref, { service })} lockedRoles={expert.lockedRoles} guest />

      {/* centred under the left column (the profile content), not the whole page: the right column is the booking rail, 21rem and a 1.25rem gap */}
      <div className="lg:pr-[22.25rem]">
        <div className="mx-auto max-w-xl text-center">
          <h2 className="text-heading text-text-primary font-extrabold tracking-tight">Connect with {first}</h2>
          <p className="text-body text-text-secondary mx-auto mt-2 max-w-md">
            Sign in to see the full profile{expert.reviewCount > 0 ? ` and ${expert.reviewCount} review${expert.reviewCount > 1 ? "s" : ""}` : ""}, and book a session. It takes a minute, and it’s free to join.
          </p>
          <div className="mx-auto mt-6 flex max-w-xs flex-col gap-3">
            <ButtonLink href={signIn} className="w-full">
              Sign in to continue
            </ButtonLink>
            <p className="text-small text-text-secondary">
              New here?{" "}
              <Link href={signUp} className="text-primary font-semibold underline underline-offset-2">
                Create a free account
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
