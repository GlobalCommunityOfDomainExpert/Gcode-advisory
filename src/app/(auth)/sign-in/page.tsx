import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/server/session";
import { safeRedirect } from "@/lib/auth/safe-redirect";
import { sharedAuthHref } from "@/lib/server/env";
import { AuthDialog } from "../_components/auth-dialog";
import { SignInForm } from "../_components/sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ redirect?: string }> }) {
  const redirectTo = safeRedirect((await searchParams).redirect);
  if (await getSession()) redirect(redirectTo);
  // One login for all of GCODE: use gcode.in's sign-in when it is configured.
  const shared = sharedAuthHref("sign-in", redirectTo);
  if (shared) redirect(shared);

  return (
    <AuthDialog title="Welcome Back" subtitle="Sign in to your GCODE account">
      <SignInForm redirectTo={redirectTo} />
    </AuthDialog>
  );
}
