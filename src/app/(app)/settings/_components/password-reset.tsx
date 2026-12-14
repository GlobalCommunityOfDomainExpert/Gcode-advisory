import { Mail } from "lucide-react";
import { buttonClasses } from "@/components/atoms/button";
import { ValueLine } from "@/components/domain";

/**
 * Changing a password goes through gcode.in's shared "Forgot password" page, which emails a reset link: one way in for all
 * of GCODE, and nothing to secure here. A plain <a>, not next/link: the page lives outside this app's base path.
 */
export function PasswordReset({ href }: { href: string }) {
  return (
    <ValueLine
      text="••••••••••"
      sub="We email you a secure link to set a new one."
      action={
        <a href={href} className={buttonClasses("outline", "sm")}>
          <Mail className="size-4" aria-hidden="true" /> Email me a reset link
        </a>
      }
    />
  );
}
