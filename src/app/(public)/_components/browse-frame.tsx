"use client";

import { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AppShell, Navbar } from "@/components/layout";
import { signOut as endSession } from "@/lib/auth/client";

/** The frame for a browse-only (admin) account on public pages: no sidebar or bell, just Experts, Events and Sign out. */
export function BrowseFrame({ children }: { children: ReactNode }) {
  const router = useRouter();

  async function signOut() {
    await endSession();
    router.replace("/sign-in");
    router.refresh();
  }

  return (
    <AppShell
      navbar={
        <Navbar
          links={[
            { label: "Experts", href: "/directory" },
            { label: "Events", href: "/events", site: true },
            { label: "My Events", href: "/events/my-events", site: true },
          ]}
          secondaryCtaLabel="Sign out"
          onSecondaryCtaClick={signOut}
          ctaLabel=""
        />
      }
    >
      <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">{children}</div>
    </AppShell>
  );
}
