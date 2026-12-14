import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/server/session";
import { safeRedirect } from "@/lib/auth/safe-redirect";
import { sharedAuthHref } from "@/lib/server/env";
import { ROLE_BY_NAME } from "@/lib/profile/types";
import { ToSharedAuth } from "../_components/to-shared-auth";
import { NoAdvisoryRole } from "../_components/no-advisory-role";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ redirect?: string }> }) {
  const redirectTo = safeRedirect((await searchParams).redirect);
  const session = await getSession();
  if (session) {
    // a person with an Advisory role has nothing to do here; a person without one must not be bounced back to the app (which bounces them here)
    if (ROLE_BY_NAME[session.roleName]) redirect(redirectTo);
    return <NoAdvisoryRole email={session.email} roleName={session.roleName} />;
  }

  // Accounts are created on gcode.in's shared sign-up, which sends people back here afterwards.
  return <ToSharedAuth href={sharedAuthHref("sign-up", redirectTo)} />;
}
