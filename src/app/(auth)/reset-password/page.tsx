import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sharedAuthPage } from "@/lib/server/env";
import { isResetToken } from "@/lib/auth/validators";
import { AuthDialog } from "../_components/auth-dialog";
import { ResetPasswordForm } from "../_components/reset-password-form";

export const metadata: Metadata = { title: "Reset password", robots: { index: false }, referrer: "no-referrer" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  // Links Advisory already emailed still work: gcode.in reads the same GCODE_PASSWORD_RESETS tokens.
  const shared = sharedAuthPage(isResetToken(token) ? `/reset-password?token=${encodeURIComponent(token)}` : "/forgot-password");
  if (shared) redirect(shared);
  return (
    <AuthDialog closeTo="/sign-in" title="Reset Password" subtitle="Choose a new, secure password">
      <ResetPasswordForm token={isResetToken(token) ? token : null} />
    </AuthDialog>
  );
}
