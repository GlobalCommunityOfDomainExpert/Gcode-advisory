import { isUserId } from "../../lib/user-id";
import { standalone, type DbSource } from "../db/transaction";

/** What gcode_profile_api.resolve_user checked after the token: the signed-in user must still exist. */
export async function userExists(userId: string, source: DbSource = standalone): Promise<boolean> {
  if (!isUserId(userId)) return false;
  const db = await source();
  // bound as text: Oracle reads it as NUMBER (no digits lost), Postgres as uuid
  return (await db.queryOne("SELECT 1 AS found FROM gcode_users WHERE user_id = :userId AND email NOT LIKE '%@deleted.invalid'", { userId })) !== null;
}
