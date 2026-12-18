import { checkOrigin, fail, isResponse, json, limited } from "@/lib/server/guard";
import { relayError } from "@/lib/server/booking";
import { resolveCall } from "@/lib/server/meeting";
import { backend } from "@/lib/server/backend";
import { requireProfile } from "@/lib/server/profile";
import type { JoinInfo } from "@/lib/booking/types";

const SLUG = /^[a-z0-9-]{8,20}$/;

/**
 * "Join now": POST /api/call/<slug>/join. The database decides who may enter and when; this makes or looks up the VideoSDK room and
 * answers with this person's token for it (or the stand-in room's link).
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const blockedOrigin = checkOrigin(request);
  if (blockedOrigin) return blockedOrigin;
  const ctx = await requireProfile();
  if (isResponse(ctx)) return ctx;
  const slug = (await params).slug.toLowerCase();
  if (!SLUG.test(slug)) return fail("We couldn’t find that session.", 404);
  const blocked = await limited([[`call:join:${ctx.session.userId}`, 120, 10 * 60]]);
  if (blocked) return blocked;

  const res = await backend<JoinInfo>(`/bookings/call/${slug}`, { token: ctx.session.token });
  if (!res.ok) return relayError(res);
  const info = res.data;

  const link = await resolveCall(ctx.session.token, info);
  if (link.kind === "link") return json({ kind: "link", url: link.url, external: link.external });
  if (link.kind === "room") return json({ kind: "room", token: link.token, roomId: link.roomId });
  return json(link);
}
