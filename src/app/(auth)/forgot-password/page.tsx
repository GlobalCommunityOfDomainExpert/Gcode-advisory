import type { Metadata } from "next";
import { sharedAuthPage } from "@/lib/server/env";
import { ToSharedAuth } from "../_components/to-shared-auth";

export const metadata: Metadata = { title: "Forgot password", robots: { index: false } };

/** Passwords are reset on gcode.in (same GCODE_PASSWORD_RESETS table). */
export default function ForgotPasswordPage() {
  return <ToSharedAuth href={sharedAuthPage("/forgot-password")} />;
}
