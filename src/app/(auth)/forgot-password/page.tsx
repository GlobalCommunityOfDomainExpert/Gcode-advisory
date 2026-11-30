import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { sharedAuthPage } from "@/lib/server/env";
import { AuthDialog } from "../_components/auth-dialog";
import { ForgotPasswordForm } from "../_components/forgot-password-form";

export const metadata: Metadata = { title: "Forgot password" };

export default function ForgotPasswordPage() {
  // One login for all of GCODE: reset on gcode.in when it is configured (same GCODE_PASSWORD_RESETS table).
  const shared = sharedAuthPage("/forgot-password");
  if (shared) redirect(shared);
  return (
    <AuthDialog closeTo="/sign-in" title="Forgot Password" subtitle="Enter your email and we’ll send you a link to reset it">
      <ForgotPasswordForm />
    </AuthDialog>
  );
}
