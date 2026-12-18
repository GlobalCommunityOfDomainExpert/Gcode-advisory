import { BASE_PATH } from "@/lib/base-path";
import { ROLE_BY_NAME } from "@/lib/profile/types";
import { attempt } from "@/lib/server/attempt";
import { directoryService } from "@/server/modules/directory/directory.service";
import { getSession } from "@/lib/server/session";

const REF = /^[0-9a-f]{16}$/;

// relative Location: right behind any proxy or domain
const to = (path: string) => new Response(null, { status: 307, headers: { Location: `${BASE_PATH}${path}`, "Cache-Control": "no-store" } });

/**
 * Where sign-in and sign-up send someone who started on a guest preview: on to that expert's page, or straight into booking when they had
 * pressed a Book button (?book=1). A route handler, so it is a plain redirect: nothing renders, and no history entry for Back to bounce through.
 */
export async function GET(request: Request, { params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  if (!REF.test(ref)) return to("/directory");

  const session = await getSession();
  if (!session) return to(`/directory/preview/${ref}`);

  const res = await attempt(() => directoryService.refSlug(ref), "directory");
  // unpublished since, or a database without the new route: the directory is the honest fallback
  if (!res.ok || !res.data.slug) return to("/directory");

  const slug = encodeURIComponent(res.data.slug);
  const query = new URL(request.url).searchParams;
  if (query.get("book") !== "1" || !ROLE_BY_NAME[session.roleName]) return to(`/experts/${slug}`);

  const expert = await attempt(() => directoryService.publicProfile(res.data.slug!), "directory");
  if (!expert.ok || !expert.data.bookable) return to(`/experts/${slug}`);
  const service = expert.data.services.find((s) => s.title === query.get("service"));
  return to(`/book/${expert.data.userId}${service ? `?service=${service.id}` : ""}`);
}
