import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/server/session";
import { safeRedirect } from "@/lib/auth/safe-redirect";
import { sharedAuthHref } from "@/lib/server/env";
import { toSharedAuth } from "@/lib/server/shared-auth";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false },
};

/** One login for all of GCODE: signing in happens on gcode.in, which sends people back here afterwards. */
export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string }>;
}) {
  const redirectTo = safeRedirect((await searchParams).redirect);
  if (await getSession()) redirect(redirectTo);
  return toSharedAuth(sharedAuthHref("sign-in", redirectTo));
}
