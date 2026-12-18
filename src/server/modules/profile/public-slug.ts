import type { Tx } from "../booking/core";

// Postgres version of GCODE_PUBLIC_SLUG: the expert's public address, made from their name the first time it is asked
// for. Plain SQL so nothing has to be added to the shared public schema.

const base = (name: string | null) =>
  (name ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "") || "expert";

/** The slug, written on first use; null when the user has no profile. */
export async function publicSlug(db: Pick<Tx, "queryOne">, userId: string): Promise<string | null> {
  const row = await db.queryOne<{ public_slug: string | null; full_name: string | null }>(
    "SELECT p.public_slug, u.full_name FROM gcode_profiles p JOIN gcode_users u ON u.user_id = p.user_id WHERE p.user_id = :userId",
    { userId },
  );
  if (!row) return null;
  if (row.public_slug) return row.public_slug;

  const stem = base(row.full_name);
  const tries = Array.from({ length: 30 }, (_, i) => (i === 0 ? stem : `${stem}-${i + 1}`));
  tries.push(`${stem}-${crypto.randomUUID().replace(/-/g, "").slice(0, 6)}`);
  for (const slug of tries) {
    // taken slugs are skipped instead of hitting the unique index, which would abort the caller's transaction
    const set = await db.queryOne<{ public_slug: string }>(
      `UPDATE gcode_profiles SET public_slug = :slug
        WHERE user_id = :userId AND public_slug IS NULL
          AND NOT EXISTS (SELECT 1 FROM gcode_profiles o WHERE o.public_slug = :slug)
        RETURNING public_slug`,
      { slug, userId },
    );
    if (set) return set.public_slug;
    const now = await db.queryOne<{ public_slug: string | null }>("SELECT public_slug FROM gcode_profiles WHERE user_id = :userId", { userId });
    if (now?.public_slug) return now.public_slug;
  }
  return null;
}
