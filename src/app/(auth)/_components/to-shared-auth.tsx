"use client";

import { useEffect } from "react";

/**
 * Sends the browser to gcode.in's shared sign-in, sign-up or password page. A client hop, not redirect(): the href is
 * usually a same-domain path outside this app ("/sign-in?..."), and redirect() would put /advisory in front of it.
 */
export function ToSharedAuth({ href }: { href: string }) {
  useEffect(() => {
    window.location.replace(href);
  }, [href]);

  return (
    <p className="text-text-secondary grid place-items-center px-6 py-16 text-center text-sm">
      <span>
        Taking you to GCODE sign-in…{" "}
        <a href={href} className="text-primary font-semibold underline">
          Continue
        </a>
      </span>
    </p>
  );
}
