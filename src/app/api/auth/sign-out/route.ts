import { isResponse, json, readJson } from "@/lib/server/guard";
import { clearSession } from "@/lib/server/session";

export async function POST(request: Request) {
  const body = await readJson(request);
  if (isResponse(body)) return body;
  await clearSession();
  return json({ ok: true });
}
