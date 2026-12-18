import type { Metadata } from "next";
import { sharedAuthPage } from "@/lib/server/env";
import { isResetToken } from "@/lib/auth/validators";
import { toSharedAuth } from "@/lib/server/shared-auth";

export const metadata: Metadata = {
  title: "Reset password",
  robots: { index: false },
  referrer: "no-referrer",
};

/** Links Advisory already emailed still work: gcode.in reads the same GCODE_PASSWORD_RESETS tokens. */
export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return toSharedAuth(
    sharedAuthPage(
      isResetToken(token)
        ? `/reset-password?token=${encodeURIComponent(token)}`
        : "/forgot-password",
    ),
  );
}
