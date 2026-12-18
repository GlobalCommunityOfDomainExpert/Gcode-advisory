import { getBlobStore } from "@globalcommunityofdomainexpert/storage";
import { z } from "zod";
import { clearSession } from "@/lib/server/session";
import { isPostgres } from "@/server/db/dialect";
import { AppError } from "@/server/http/errors";
import { route } from "@/server/http/handler";
import { requireSameOrigin } from "@/server/http/same-origin";
import { ServiceError } from "@/server/http/service-error";
import { deletionService } from "@/server/modules/account/deletion";
import { sendDeletionMails } from "@/server/modules/account/deletion-mail";
import { profileRole } from "@/server/modules/profile/profile.service";
import type { RateLimitRule } from "@/server/rate-limit/rate-limit";

// Counted per account, not per address: the limit follows the person being deleted.
const rateLimit: RateLimitRule[] = [
  { name: "account-delete", limit: 5, windowSec: 10 * 60, key: ({ user }) => (user as { userId: string }).userId },
];

const CODES = { 400: "VALIDATION", 403: "FORBIDDEN", 404: "NOT_FOUND", 409: "CONFLICT" } as const;

/** Postgres only, and business-rule refusals keep their wording. */
async function run<T>(step: () => Promise<T>): Promise<T> {
  if (!isPostgres()) throw new AppError("NOT_FOUND", "Account deletion is not available yet.");
  try {
    return await step();
  } catch (err) {
    if (err instanceof ServiceError) throw new AppError(CODES[err.status], err.message);
    throw err;
  }
}

// GET /api/v1/account/delete → { data: DeletionPreview } (signed in)
// What deleting would cancel and cost.
export const GET = route({}, async ({ user }) => {
  profileRole(user);
  return run(() => deletionService.preview(user.userId));
});

// POST /api/v1/account/delete { "confirm": "DELETE" } → { data: { deleted: true } } (signed in)
// Deletes the account for good.
export const POST = route(
  { body: z.object({ confirm: z.literal("DELETE", { message: "Type DELETE to confirm." }) }), rateLimit },
  async ({ req, user }) => {
    requireSameOrigin(req);
    profileRole(user);
    const gone = await run(() => deletionService.remove(user.userId));
    await clearSession();
    await sendDeletionMails(gone).catch((err) => console.error("[account:delete:mail]", (err as Error).message));
    const bucket = process.env.STORAGE_PROFILE_BUCKET || process.env.OCI_PROFILE_BUCKET_NAME;
    if (bucket && gone.files.length) {
      try {
        const store = await getBlobStore(bucket);
        for (const url of gone.files) {
          const key = store.keyFromUrl(url);
          if (key) await store.delete(key);
        }
      } catch (err) {
        console.error("[account:delete:files]", (err as Error).message);
      }
    }
    return { deleted: true };
  },
);
