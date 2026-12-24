import { redirect } from "next/navigation";
import { requestOrigin } from "./env";

/**
 * Sends the browser straight to gcode.in's shared sign-in, sign-up or password page with a server redirect, so no
 * "taking you to sign-in" page shows in between. The URL is made absolute first: redirect() puts the /advisory base
 * path in front of a bare "/sign-in", which would point back into this app.
 */
export async function toSharedAuth(href: string): Promise<never> {
  redirect(
    /^https?:\/\//.test(href) ? href : `${await requestOrigin()}${href}`,
  );
}
