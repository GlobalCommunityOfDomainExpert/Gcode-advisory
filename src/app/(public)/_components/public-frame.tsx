"use client";

import { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { GuestShell } from "@/components/layout";
import { guestAuthHref, guestReturnPath } from "@/lib/booking/guest";

/** The signed-out frame for public pages. A client component only because the navbar buttons need the router. */
export function PublicFrame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  // read at click time, so the filters in the address come back too
  const go = (page: "sign-in" | "sign-up") => router.push(guestAuthHref(page, guestReturnPath(pathname, window.location.search)));
  return (
    <GuestShell
      links={[{ label: "Events", href: "/events", site: true }]}
      onSignIn={() => go("sign-in")}
      onRegister={() => go("sign-up")}
    >
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">{children}</div>
    </GuestShell>
  );
}
