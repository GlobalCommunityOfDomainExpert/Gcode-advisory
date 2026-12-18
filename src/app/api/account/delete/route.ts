import { getBlobStore } from "@globalcommunityofdomainexpert/storage";
import { checkOrigin, fail, isResponse, json, limited } from "@/lib/server/guard";
import { requireProfile } from "@/lib/server/profile";
import { clearSession } from "@/lib/server/session";
import { isPostgres } from "@/server/db/dialect";
import { ServiceError } from "@/server/http/service-error";
import { deletionService } from "@/server/modules/account/deletion";
import { sendDeletionMails } from "@/server/modules/account/deletion-mail";

const unavailable = () => fail("Account deletion is not available yet.", 404);

function failed(err: unknown) {
  if (err instanceof ServiceError) return fail(err.message, err.status);
  console.error("[account:delete]", (err as Error).message?.split("\n")[0]);
  return fail("Something went wrong. Your account was not deleted.", 500);
}

/** What deleting would cancel and cost. GET /api/account/delete */
export async function GET() {
  if (!isPostgres()) return unavailable();
  const ctx = await requireProfile();
  if (isResponse(ctx)) return ctx;
  try {
    return json(await deletionService.preview(ctx.session.userId));
  } catch (err) {
    return failed(err);
  }
}

/** Deletes the account for good. POST /api/account/delete { "confirm": "DELETE" } */
export async function POST(request: Request) {
  if (!isPostgres()) return unavailable();
  const blockedOrigin = checkOrigin(request);
  if (blockedOrigin) return blockedOrigin;
  const ctx = await requireProfile();
  if (isResponse(ctx)) return ctx;
  const blocked = await limited([[`account:delete:${ctx.session.userId}`, 5, 10 * 60]]);
  if (blocked) return blocked;
  const body = (await request.json().catch(() => null)) as { confirm?: unknown } | null;
  if (body?.confirm !== "DELETE") return fail("Type DELETE to confirm.");
  try {
    const gone = await deletionService.remove(ctx.session.userId);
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
    return json({ deleted: true });
  } catch (err) {
    return failed(err);
  }
}
