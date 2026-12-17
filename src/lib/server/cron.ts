import { timingSafeEqual } from "node:crypto";

/** Schedulers call with  Authorization: Bearer <CRON_SECRET>. */
export function fromScheduler(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret ?? ""}`;
  return !!secret && secret.length >= 16 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}
