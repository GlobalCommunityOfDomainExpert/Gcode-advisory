import { route } from "@/server/http/handler";
import { AppError } from "@/server/http/errors";
import { perIp } from "@/server/rate-limit/rate-limit";
import { FILE_RULES, fileKindParamsSchema, fileQuerySchema } from "@/server/modules/profile/profile.schemas";
import { profileService } from "@/server/modules/profile/profile.service";

// The largest rule (the deck); each kind's own limit is checked by the service.
const MAX_BYTES = Math.max(...Object.values(FILE_RULES).map((r) => r.maxBytes));

// POST /api/v1/profile/files/:kind?name=<file name> — the file's raw bytes as the body. → { data: { profile, completion } }
// (signed in) The bytes decide the type, not the declared Content-Type or name.
export const POST = route(
  {
    params: fileKindParamsSchema,
    query: fileQuerySchema,
    rateLimit: [perIp("profile-upload", 20, 10 * 60)],
  },
  async ({ params, query, req, user }) => {
    // Refuse oversized uploads before reading them into memory.
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024) throw AppError.badRequest("That file is too large.");
    const bytes = new Uint8Array(await req.arrayBuffer());
    return profileService.uploadFile(user, params.kind, bytes, query.name ?? "");
  },
);
