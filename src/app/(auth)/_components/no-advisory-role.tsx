"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, ButtonLink } from "@/components/atoms";
import { buttonClasses } from "@/components/atoms/button";
import { signOut as endSession } from "@/lib/auth/client";
import { isBrowseOnly } from "@/lib/profile/types";

/**
 * Shown to someone who is signed in but whose account has none of the four Advisory roles (for example an account made on Events for
 * another purpose). Without this page, /dashboard sent them to /sign-up and /sign-up sent them straight back: an endless loop.
 */
export function NoAdvisoryRole({ email, roleName }: { email?: string; roleName: string }) {
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function signOut() {
    setBusy(true);
    await endSession();
    router.replace("/sign-in");
    router.refresh();
  }

  const admin = isBrowseOnly(roleName);
  const investor = roleName === "INVESTOR";
  const who = email ? <span className="text-text-primary font-medium">{email}</span> : "This account";

  return (
    <div className="mx-auto w-full max-w-md px-4 py-10 text-center">
      <h1 className="text-heading font-extrabold">{investor ? "Investor profiles are coming soon" : admin ? "You’re signed in as an admin" : "This account can’t use Advisory yet"}</h1>
      {admin ? (
        <p className="text-body text-text-secondary mt-3">
          {who} can browse experts here{investor ? ". Your investor profile and bookings aren’t open yet." : ", but profiles and bookings need a Domain Expert, Intern, Business or Institution account."}
        </p>
      ) : (
        <>
          <p className="text-body text-text-secondary mt-3">
            {who} is signed in, but its role
            {roleName && roleName !== "NONE" ? ` (${roleName})` : ""} is not one of the Advisory roles: Domain Expert, Intern, Business or Institution.
          </p>
          <p className="text-small text-text-secondary mt-3">Sign out and use an account with one of those roles, or contact support to have a role added to this one.</p>
        </>
      )}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {/* Events is another app on this domain: a plain link, since <Link> would put /advisory in front. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/events" className={buttonClasses("primary", "md")}>
          Go to Events
        </a>
        {admin && (
          <ButtonLink href="/directory" variant="outline">
            Browse experts
          </ButtonLink>
        )}
        <Button variant="ghost" loading={busy} onClick={signOut}>
          Sign out
        </Button>
      </div>
    </div>
  );
}
