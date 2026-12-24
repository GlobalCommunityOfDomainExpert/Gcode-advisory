import { NextResponse } from "next/server";
import { ROLE_BY_NAME, type ProfileRole } from "@/lib/profile/types";
import { profileService } from "@/server/modules/profile/profile.service";
import type { ProfileView } from "@/server/modules/profile/profile.schemas";
import { fail } from "./guard";
import { getSession, type Session } from "./session";

export type { ProfileView };

export interface ProfileContext {
  session: Session;
  role: ProfileRole;
}

/** The signed-in user and their profile role. Who is asking comes from the session cookie, never from the request. */
export async function requireProfile(): Promise<ProfileContext | NextResponse> {
  const session = await getSession();
  if (!session) return fail("Please sign in.", 401);
  const role = ROLE_BY_NAME[session.roleName];
  if (!role) return fail("Finish choosing who you are first.", 403);
  return { session, role };
}

/** The caller's profile, normalised, with its completion, straight from the profile service; null when it can't be read. */
export async function loadProfile(ctx: ProfileContext): Promise<ProfileView | null> {
  const { userId, roleName, fullName } = ctx.session;
  return profileService.load({ userId, role: roleName, fullName }).catch(() => null);
}
