import { v1Request } from "@/lib/api/client";
/** Browser side of the auth API (/api/v1/auth), as in Gcode-Events. The backend is never called from the browser. */

/** Ends the shared GCODE session. Best effort: an expired cookie is rejected server-side anyway. */
export async function signOut(): Promise<void> {
  await v1Request("/auth/sign-out", { method: "POST" }).catch(() => {});
}
