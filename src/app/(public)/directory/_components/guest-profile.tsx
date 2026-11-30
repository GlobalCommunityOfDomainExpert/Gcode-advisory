import Link from "next/link";
import { Lock } from "lucide-react";
import { ButtonLink, Icon } from "@/components/atoms";
import { ExpertPublicView } from "@/components/profile-view/expert-public-view";
import { GUEST_SIGN_IN, guestAsPublic } from "@/lib/booking/guest";
import type { GuestExpertProfile } from "@/lib/booking/types";

/**
 * The teaser page for a signed-out visitor, the way a members-only article is cut: the real profile page, drawn by the same component,
 * reads normally and then fades into the page colour over a long, even gradient. The sign-in block sits on the page itself right where the
 * fade ends, not on top of the content. What is under the fade is made-up filler: the database never sent the real contents, so the
 * fade is only a look. The gradient must end in the exact page colour (`page`), or a visible band shows.
 */
export function GuestProfile({ expert }: { expert: GuestExpertProfile }) {
  const behind = [
    expert.careerCount > 0 && `Experience (${expert.careerCount})`,
    expert.educationCount > 0 && `Education (${expert.educationCount})`,
    expert.reviewCount > 0 && `Reviews (${expert.reviewCount})`,
  ].filter(Boolean);

  return (
    <div className="pb-16">
      <div className="relative max-h-[62rem] overflow-clip">
        <ExpertPublicView
          e={guestAsPublic(expert)}
          session={null}
          signInHref={GUEST_SIGN_IN}
          guest
        />
        {/* one smooth fade: clear at the top, fully the page colour at the bottom, no hard edge anywhere */}
        <div
          aria-hidden="true"
          className="from-page via-page/85 pointer-events-none absolute inset-x-0 bottom-0 h-[32rem] bg-linear-to-t from-15% via-50% to-transparent"
        />
      </div>

      {/* centred under the left column (the profile content), not the whole page: the right column is the booking rail, 21rem and a 1.25rem gap */}
      <div className="relative -mt-6 lg:pr-[22.25rem]">
        <div className="mx-auto max-w-xl text-center">
          <span className="bg-surface-light border-border-light text-primary mx-auto grid size-11 place-items-center rounded-full border shadow-sm">
            <Icon icon={Lock} size="sm" />
          </span>
          <h2 className="text-heading text-text-primary mt-4 font-extrabold tracking-tight">
            Sign in to read the full profile
          </h2>
          <p className="text-body text-text-secondary mx-auto mt-2 max-w-md">
            See {expert.initials}’s full story and book a session. It takes a
            minute, and it’s free to join.
          </p>
          {behind.length > 0 && (
            <p className="text-small text-text-secondary mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              <span className="font-semibold">Also inside:</span>
              {behind.map((b) => (
                <span key={String(b)}>{b}</span>
              ))}
            </p>
          )}
          <div className="mx-auto mt-6 flex max-w-xs flex-col gap-3">
            <ButtonLink href={GUEST_SIGN_IN} className="w-full">
              Sign in to continue
            </ButtonLink>
            <p className="text-small text-text-secondary">
              New here?{" "}
              <Link
                href="/sign-up"
                className="text-primary font-semibold underline underline-offset-2"
              >
                Create a free account
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
