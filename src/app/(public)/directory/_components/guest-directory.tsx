import Link from "next/link";
import { CalendarCheck, Search, UserRoundSearch } from "lucide-react";
import { Avatar, ButtonLink, Icon } from "@/components/atoms";
import { guestAuthHref } from "@/lib/booking/guest";
import { directoryHref, type DirectoryQuery } from "@/lib/booking/directory-query";
import type { DirectoryFilters, GuestDirectoryList } from "@/lib/booking/types";

/**
 * The welcome band of the signed-out directory: what GCODE is for, real faces and counts from the list below, the ways to join,
 * and the busiest areas as one-tap searches.
 */
export function GuestHero({ list, areas, query }: { list: GuestDirectoryList; areas: DirectoryFilters["expertise"]; query: DirectoryQuery }) {
  const returnTo = directoryHref(query);
  const top = [...areas].sort((a, b) => b.count - a.count).slice(0, 6);

  return (
    <section className="py-6">
      <div className="from-primary to-primary-hover rounded-md bg-linear-to-br p-6 sm:p-10">
        <h1 className="text-display max-w-2xl font-extrabold tracking-tight text-white">Meet people who’ve already done it</h1>
        <p className="text-large mt-3 max-w-xl text-white/75">
          Domain experts are hard to reach. Here you can see who they are, what they’ve done, and book a 1:1 with them.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <ButtonLink href={guestAuthHref("sign-up", returnTo)} variant="accent">
            Join free
          </ButtonLink>
          <ButtonLink href={guestAuthHref("sign-in", returnTo)} variant="onDark">
            Sign in
          </ButtonLink>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex -space-x-3" aria-hidden="true">
            {list.items.slice(0, 5).map((g) => (
              <Avatar key={g.ref} src={g.photoUrl ?? undefined} alt={g.name ?? g.initials} sizeClassName="size-11" fillClassName="ring-2 ring-white" />
            ))}
          </div>
          <p className="text-body text-white/85">
            <span className="font-bold text-white">{list.total} domain experts</span>
            {list.bookable > 0 && `, ${list.bookable} open to book now`}
          </p>
        </div>
      </div>

      {top.length > 0 && (
        <nav aria-label="Browse by area" className="mt-5 flex flex-wrap items-center gap-2">
          <span className="text-small text-text-secondary mr-1 font-medium">Browse by area</span>
          {top.map((a) => (
            <Link
              key={a.value}
              href={directoryHref({ ...query, domain: a.value })}
              className="bg-surface-light border-border-light text-small text-text-primary hover:border-primary focus-visible:ring-primary rounded-full border px-3.5 py-1.5 font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              {a.value} <span className="text-text-secondary">{a.count}</span>
            </Link>
          ))}
        </nav>
      )}
    </section>
  );
}

/** Under the one page a guest gets: how many more there are, what joining opens up, and the way in. */
export function GuestJoin({ total, shown, paymentsEnabled, returnTo }: { total: number; shown: number; paymentsEnabled: boolean; returnTo: string }) {
  const more = total - shown;
  const perks = [
    { icon: Search, title: "See everyone", text: "The whole directory, with every filter." },
    { icon: UserRoundSearch, title: "Know them fully", text: "Recent roles, companies and what others said." },
    { icon: CalendarCheck, title: "Talk 1:1", text: paymentsEnabled ? "Pick a time and send a request." : "Pick a time and send a request. Sessions are free right now." },
  ];

  return (
    <section className="bg-surface-light border-border-light mt-2 mb-10 rounded-md border p-6 text-center shadow-sm sm:p-10">
      <h2 className="text-heading text-text-primary font-extrabold tracking-tight">
        {more > 0 ? `${more} more expert${more > 1 ? "s are" : " is"} waiting` : "There’s more behind each profile"}
      </h2>
      <p className="text-body text-text-secondary mt-2">Join free and carry on from right here.</p>

      <ul className="mx-auto mt-8 grid max-w-3xl gap-6 sm:grid-cols-3">
        {perks.map((p) => (
          <li key={p.title}>
            <span className="bg-primary-light text-primary mx-auto grid size-11 place-items-center rounded-full">
              <Icon icon={p.icon} />
            </span>
            <p className="text-body text-text-primary mt-3 font-bold">{p.title}</p>
            <p className="text-small text-text-secondary mt-1">{p.text}</p>
          </li>
        ))}
      </ul>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <ButtonLink href={guestAuthHref("sign-up", returnTo)} variant="accent">
          Join free
        </ButtonLink>
        <ButtonLink href={guestAuthHref("sign-in", returnTo)} variant="secondary">
          Sign in
        </ButtonLink>
      </div>
    </section>
  );
}
