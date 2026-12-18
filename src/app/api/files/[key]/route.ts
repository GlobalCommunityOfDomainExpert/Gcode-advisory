import { standalone } from "@/server/db/transaction";
import { isPostgres } from "@/server/db/dialect";

const notFound = () => new Response("Not found", { status: 404 });

/**
 * An uploaded file (photo, banner, logo, pitch deck) by its unguessable key: what ORDS served at /v1/profiles/files/:key.
 * Postgres only: on Oracle the stored addresses still point at ORDS. A new upload gets a new key, so it can be cached.
 */
export async function GET(_: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!isPostgres() || !/^[0-9a-f]{32}$/.test(key)) return notFound();
  const db = await standalone();
  const file = await db.queryOne<{ name: string; mime: string; content: Buffer | null }>(
    "SELECT name, mime, content FROM gcode_profile_files WHERE public_key = :key",
    { key },
  );
  if (!file?.content) return notFound();
  const image = file.mime === "image/png" || file.mime === "image/jpeg";
  return new Response(new Uint8Array(file.content), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `${image ? "inline" : "attachment"}; filename="${file.name.replace(/[^A-Za-z0-9._-]/g, "-")}"`,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
