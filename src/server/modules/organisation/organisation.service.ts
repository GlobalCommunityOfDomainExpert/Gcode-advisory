import "server-only";
import { isPostgres } from "../../db/dialect";
import { transaction, type TransactionHandle } from "../../db/transaction";
import { AppError } from "../../http/errors";
import { recompute, roleOf } from "../profile/profile.recompute";

// An organisation account's owner-only actions: handing it to a colleague, and GCODE's review of the "Verified" badge.
// Postgres only, like the fields it works on.

export interface IncomingTransfer {
  from: string;
  organisation: string;
}

export interface VerificationRequest {
  userId: string;
  organisation: string;
  owner: string;
  email: string;
  workEmail: string;
  website: string;
  regNo: string;
  proofUrl: string | null;
}

const UTC_NOW = "now() AT TIME ZONE 'utc'";

function onlyPostgres() {
  if (!isPostgres()) throw new AppError("NOT_FOUND", "Not available.");
}

const run = <T>(work: (db: TransactionHandle) => Promise<T>) => {
  onlyPostgres();
  return transaction(work);
};

export const organisationService = {
  /** Asks a colleague to take over. Nothing changes until they accept. */
  requestTransfer: (userId: string, email: string) =>
    run(async (db) => {
      const role = await roleOf(db, userId);
      if (role !== "startup" && role !== "institute" && role !== "investor") throw AppError.forbidden("Only an organisation account can be transferred.");
      const own = await db.queryOne<{ email: string }>("SELECT lower(email) AS email FROM gcode_users WHERE user_id = :userId", { userId });
      if (own?.email === email) throw AppError.badRequest("That is your own email.");
      await db.execute("INSERT INTO gcode_profiles (user_id) VALUES (:userId) ON CONFLICT DO NOTHING", { userId });
      await db.execute("INSERT INTO gcode_profile_private (user_id) VALUES (:userId) ON CONFLICT DO NOTHING", { userId });
      await db.execute(`UPDATE gcode_profile_private SET transfer_to = :email, updated_at = ${UTC_NOW} WHERE user_id = :userId`, { email, userId });
      return { transferTo: email };
    }),

  cancelTransfer: (userId: string) =>
    run(async (db) => {
      await db.execute(`UPDATE gcode_profile_private SET transfer_to = NULL, updated_at = ${UTC_NOW} WHERE user_id = :userId`, { userId });
      return { transferTo: "" };
    }),

  /** Organisations waiting for the signed-in person to accept. */
  incoming: (userId: string): Promise<IncomingTransfer[]> =>
    !isPostgres()
      ? Promise.resolve([])
      : transaction(async (db) =>
          (
            await db.query<IncomingTransfer & Record<string, unknown>>(
              `SELECT x.user_id AS "from", coalesce(p.display_name, u.full_name) AS organisation
                 FROM gcode_profile_private x
                 JOIN gcode_profiles p ON p.user_id = x.user_id
                 JOIN gcode_users u ON u.user_id = x.user_id
                 JOIN gcode_users me ON me.user_id = :userId AND lower(me.email) = x.transfer_to`,
              { userId },
            )
          ).rows,
        ),

  /**
   * The organisation's profile, files and contacts move to the person accepting. They must have signed up with the same
   * category (nobody's role is changed here) and have nothing published of their own. Past sessions stay with the old owner.
   */
  accept: (userId: string, from: string) =>
    run(async (db) => {
      const offer = await db.queryOne<{ ok: number }>(
        `SELECT 1 AS ok FROM gcode_profile_private x
           JOIN gcode_users me ON me.user_id = :userId AND lower(me.email) = x.transfer_to
          WHERE x.user_id = :owner
            FOR UPDATE OF x`,
        { userId, owner: from },
      );
      if (!offer) throw new AppError("NOT_FOUND", "That transfer is no longer waiting for you.");
      const role = await roleOf(db, userId);
      if (!role || role !== (await roleOf(db, from))) throw new AppError("CONFLICT", "Sign up with the same category as the organisation to accept it.");
      await db.execute("INSERT INTO gcode_profiles (user_id) VALUES (:userId) ON CONFLICT DO NOTHING", { userId });
      const mine = await db.queryOne<{ published: string }>("SELECT published FROM gcode_profiles WHERE user_id = :userId", { userId });
      if (mine?.published === "Y") throw new AppError("CONFLICT", "Unpublish your own profile first: accepting replaces it.");

      const both = { userId, owner: from };
      for (const table of ["gcode_profile_private", "gcode_profile_files", "gcode_profile_contacts"]) {
        await db.execute(`DELETE FROM ${table} WHERE user_id = :userId`, { userId });
        await db.execute(`UPDATE ${table} SET user_id = :userId WHERE user_id = :owner`, both);
      }
      // the old owner's personal details do not travel
      await db.execute(
        `UPDATE gcode_profile_private
            SET data = data - ARRAY['pocName','pocDesig','pocDept','pocPhone','pocEmail','pocAuth','backupName','backupEmail'],
                transfer_to = NULL, updated_at = ${UTC_NOW}
          WHERE user_id = :userId`,
        { userId },
      );
      await db.execute(
        `UPDATE gcode_profiles p SET display_name = o.display_name, pitch = o.pitch, details = o.details, updated_at = ${UTC_NOW}
           FROM gcode_profiles o WHERE o.user_id = :owner AND p.user_id = :userId`,
        both,
      );
      await db.execute(
        `UPDATE gcode_users u SET location = o.location, short_bio = o.short_bio, profile_photo_url = o.profile_photo_url, updated_at = ${UTC_NOW}
           FROM gcode_users o WHERE o.user_id = :owner AND u.user_id = :userId`,
        both,
      );
      await db.execute(
        `UPDATE gcode_profiles SET display_name = NULL, pitch = NULL, details = '{}'::jsonb, published = 'N', published_at = NULL,
                completeness = 0, updated_at = ${UTC_NOW} WHERE user_id = :owner`,
        { owner: from },
      );
      await db.execute(`UPDATE gcode_users SET profile_photo_url = NULL, short_bio = NULL, updated_at = ${UTC_NOW} WHERE user_id = :owner`, { owner: from });
      await recompute(db, userId);
      return { accepted: true };
    }),

  pendingVerifications: (): Promise<VerificationRequest[]> =>
    run(async (db) =>
      (
        // the driver lowercases column names, so they are renamed after the read
        await db.query<Record<"user_id" | "organisation" | "owner" | "email" | "work_email" | "website" | "reg_no", string> & { proof_url: string | null }>(
          `SELECT x.user_id AS user_id, coalesce(p.display_name, u.full_name) AS organisation, u.full_name AS owner, u.email,
                  coalesce(x.data ->> 'pocEmail', '') AS work_email,
                  coalesce(p.details ->> 'domain', p.details ->> 'website', p.details ->> 'invWebsite', '') AS website,
                  coalesce(x.data ->> 'regNo', '') AS reg_no,
                  (SELECT '/api/files/' || f.public_key FROM gcode_profile_files f WHERE f.user_id = x.user_id AND f.kind = 'proof') AS proof_url
             FROM gcode_profile_private x
             JOIN gcode_users u ON u.user_id = x.user_id
             JOIN gcode_profiles p ON p.user_id = x.user_id
            WHERE x.verification = 'PENDING'
            ORDER BY x.updated_at
            LIMIT 100`,
          {},
        )
      ).rows.map(({ user_id, work_email, reg_no, proof_url, ...r }): VerificationRequest => ({ ...r, userId: user_id, workEmail: work_email, regNo: reg_no, proofUrl: proof_url })),
    ),

  review: (userId: string, approve: boolean) =>
    run(async (db) => {
      await db.execute(`UPDATE gcode_profile_private SET verification = :status, updated_at = ${UTC_NOW} WHERE user_id = :userId AND verification = 'PENDING'`, {
        status: approve ? "VERIFIED" : "REJECTED",
        userId,
      });
      return { done: true };
    }),
};
