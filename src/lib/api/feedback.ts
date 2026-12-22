// "Send feedback" goes to GCODE Events' feedback API, so Events and Advisory feedback land in one place. Events is
// served on the same domain under /events (gcode.in, uat.gcode.in) and reads the same gcode_session cookie, so a
// signed-in Advisory user is signed in there too. (Running this app alone on localhost, those calls 404.)

const EVENTS_API = "/events/api/v1";

export type FeedbackType = "BUG" | "IDEA" | "GENERAL";

export interface SubmitFeedbackBody {
  type: FeedbackType;
  subject?: string;
  details?: string;
  expected?: string;
  rating?: number;
  screenshotUrl?: string;
  pageUrl?: string;
  userAgent?: string;
  viewport?: string;
}

async function eventsFetch<T>(path: string, init: RequestInit): Promise<T | undefined> {
  const res = await fetch(`${EVENTS_API}${path}`, { ...init, credentials: "same-origin" });
  if (res.status === 204) return undefined;
  const json = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string } } | null;
  if (!res.ok || json?.error) {
    throw new Error(
      json?.error?.message ??
        (res.status === 401 ? "Please sign in again to send feedback." : "Couldn’t send your feedback. Please try again."),
    );
  }
  return json?.data;
}

export async function submitFeedback(body: SubmitFeedbackBody): Promise<void> {
  await eventsFetch("/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** Longest edge of an uploaded screenshot; keeps the upload well under the serverless body limit. */
const MAX_EDGE = 1600;

async function downscale(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't read that image.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("Couldn't read that image.");
  return blob;
}

/** Uploads a bug-report screenshot through Events' image upload and returns its public URL. */
export async function uploadFeedbackScreenshot(file: File): Promise<string> {
  const blob = await downscale(file).catch(() => {
    throw new Error(`${file.name}: couldn't read that image.`);
  });
  const data = await eventsFetch<{ url: string }>("/uploads/image?kind=feedback", {
    method: "POST",
    headers: { "Content-Type": blob.type || "image/jpeg" },
    body: blob,
  });
  if (!data?.url) throw new Error(`${file.name}: upload failed.`);
  return data.url;
}
