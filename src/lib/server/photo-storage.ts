import { randomUUID } from "node:crypto";
import { getBlobStore } from "@globalcommunityofdomainexpert/storage";

/**
 * Profile photos in object storage, the way Gcode-Events stores its images: uploaded by the server under a random name and read
 * straight from the bucket (so the bucket must allow public object reads). Storage goes through the shared storage package: any
 * S3-compatible service (OCI's S3 endpoint, Supabase, R2, AWS), set with STORAGE_ENDPOINT, STORAGE_REGION, STORAGE_ACCESS_KEY_ID,
 * STORAGE_SECRET_ACCESS_KEY and STORAGE_PUBLIC_URL.
 *
 * On only when a bucket is named: STORAGE_PROFILE_BUCKET, or the older OCI_PROFILE_BUCKET_NAME. Without one photos stay in the
 * database as before, so local work needs no storage keys.
 */
const bucket = () => process.env.STORAGE_PROFILE_BUCKET || process.env.OCI_PROFILE_BUCKET_NAME || "";

export const photoStorageOn = () => !!bucket();

/** Stores one photo and returns its public address. */
export async function uploadProfilePhoto(body: Uint8Array, extension: "jpg" | "png", contentType: string): Promise<string> {
  const store = await getBlobStore(bucket());
  // random, so nothing is overwritten or guessable and the address carries no user id
  const key = `photos/${randomUUID()}.${extension}`;
  await store.put(key, Buffer.from(body), { contentType, cacheControl: "public, max-age=31536000, immutable" });
  return store.publicUrl(key);
}
