import type { NextResponse } from "next/server";
import { fail, json } from "../../lib/server/guard";
import { userExists } from "../auth/user-exists";
import { ServiceError } from "./service-error";

export { ServiceError };

/** Runs a ported service call for a signed-in user and turns a refusal or failure into the route's JSON answer. */
export async function asUser(userId: string, label: string, work: () => Promise<unknown>): Promise<NextResponse> {
  try {
    if (!(await userExists(userId))) return fail("Please sign in again.", 401);
    return json(await work());
  } catch (err) {
    if (err instanceof ServiceError) return fail(err.message, err.status);
    console.error(`[${label}]`, (err as Error).message?.split("\n")[0]);
    return fail("Something went wrong. Please try again.", 502);
  }
}
