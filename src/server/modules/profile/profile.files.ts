// Upload checks for profile files, from the bytes alone: the browser's file name and content type are never trusted.

export type FileType = "png" | "jpeg" | "pdf";

export const MIME: Record<FileType, string> = { png: "image/png", jpeg: "image/jpeg", pdf: "application/pdf" };

/** What the bytes are, from their first few bytes. SVG is refused on purpose (it can carry script). */
export function sniff(b: Uint8Array): FileType | null {
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length > 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return "pdf";
  return null;
}

/** "My CV (final).PDF" -> "My-CV-final.pdf": a short, safe display name. */
export function safeName(name: string, ext: string): string {
  const base = name
    .replace(/\.[^.]*$/, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 60);
  return `${base || "file"}.${ext}`;
}
