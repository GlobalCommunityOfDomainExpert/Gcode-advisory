import { standalone, type DbSource } from "../db/transaction";

/** What gcode_profile_api.resolve_user checked after the token: the signed-in user must still exist. */
export async function userExists(userId: string, source: DbSource = standalone): Promise<boolean> {
  if (!/^\d{1,40}$/.test(userId)) return false;
  const db = await source();
  // USER_ID has up to 39 digits: bound as text so no precision is lost on the way
  return (await db.queryOne("SELECT 1 AS found FROM gcode_users WHERE user_id = TO_NUMBER(:userId)", { userId })) !== null;
}
