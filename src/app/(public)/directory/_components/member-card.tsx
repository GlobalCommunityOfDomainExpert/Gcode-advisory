import Link from "next/link";
import { MapPin } from "lucide-react";
import { Avatar, ButtonLink, Icon } from "@/components/atoms";
import { guestAuthHref } from "@/lib/booking/guest";
import { Cover } from "@/components/profile-view/cover";
import type { MemberCard } from "@/server/modules/members/members.types";

const KIND: Record<string, string> = { expert: "Domain Expert", intern: "Student / Fresher", startup: "Business", institute: "Institution", investor: "Investor" };

/** A student, business, institution or investor in the directory, laid out as the expert card is (./expert-card). */
export function MemberCardView({ member: m, guest = false }: { member: MemberCard; guest?: boolean }) {
  // a guest is asked to sign in, then lands on the profile
  const href = guest ? guestAuthHref("sign-in", `/profiles/${m.id}`) : `/profiles/${m.id}`;
  return (
    <article className="bg-surface-light border-border-light relative flex min-w-0 flex-col overflow-hidden rounded-md border shadow-sm transition-shadow duration-300 hover:shadow-md">
      <Cover name={m.name} className="grid h-44 place-items-center">
        <Avatar src={m.imageUrl ?? undefined} alt={m.name} sizeClassName="size-24" fillClassName="ring-4 ring-white shadow-lg" />
        {m.verified && <span className="bg-success text-small absolute bottom-3 left-3 rounded-sm px-2 py-0.5 font-medium text-white">Verified</span>}
      </Cover>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div>
          <h3 className="text-large text-text-primary leading-snug font-bold">
            <Link href={href} className="hover:underline focus-visible:underline after:absolute after:inset-0 after:content-['']">
              {m.name}
            </Link>
          </h3>
          {m.title && <p className="text-small text-text-secondary truncate">{m.title}</p>}
          {m.location && (
            <p className="text-small text-text-secondary mt-1 flex items-center gap-1.5">
              <Icon icon={MapPin} size="sm" className="size-3.5!" />
              {m.location}
            </p>
          )}
        </div>

        {m.chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {m.chips.slice(0, 3).map((t) => (
              <span key={t} className="text-small bg-bg-light text-text-secondary rounded-sm px-2 py-0.5 font-medium">
                {t}
              </span>
            ))}
            {m.chips.length > 3 && <span className="text-small text-text-secondary px-1">+{m.chips.length - 3}</span>}
          </div>
        )}

        {m.pitch && <p className="text-small text-text-secondary line-clamp-2">{m.pitch}</p>}

        <div className="border-border-light mt-auto flex items-center justify-between gap-3 border-t pt-4">
          <span className="bg-bg-light text-text-secondary text-small rounded-full px-2.5 py-1 font-medium">{KIND[m.category]}</span>
          <ButtonLink href={href} size="sm" variant="secondary" className="relative z-10">
            View
          </ButtonLink>
        </div>
      </div>
    </article>
  );
}
