import { randomUUID } from "node:crypto";

/**
 * Profile photos in OCI Object Storage, the way Gcode-Events stores its images: uploaded by the server with an API key, under a
 * random name, and read straight from the bucket (so the bucket must allow public object reads).
 *
 * On only when OCI_PROFILE_BUCKET_NAME is set. Without it photos stay in the database as before, so local work needs no OCI key.
 */
export const photoStorageOn = () => !!process.env.OCI_PROFILE_BUCKET_NAME;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

/** Stores one photo and returns its public address. */
export async function uploadProfilePhoto(body: Uint8Array, extension: "jpg" | "png", contentType: string): Promise<string> {
  const [common, objectstorage] = await Promise.all([import("oci-common"), import("oci-objectstorage")]);
  const region = required("OCI_REGION");
  const namespaceName = required("OCI_NAMESPACE");
  const bucketName = required("OCI_PROFILE_BUCKET_NAME");

  const client = new objectstorage.ObjectStorageClient({
    authenticationDetailsProvider: new common.SimpleAuthenticationDetailsProvider(
      required("OCI_TENANCY_OCID"),
      required("OCI_USER_OCID"),
      required("OCI_FINGERPRINT"),
      // .env files store literal "\n" for newlines in a PEM block
      required("OCI_PRIVATE_KEY").replace(/\\n/g, "\n"),
      null,
      common.Region.fromRegionId(region),
    ),
  });

  // random, so nothing is overwritten or guessable and the address carries no user id
  const objectName = `photos/${randomUUID()}.${extension}`;
  await client.putObject({
    namespaceName,
    bucketName,
    objectName,
    putObjectBody: Buffer.from(body),
    contentLength: body.length,
    contentType,
    cacheControl: "public, max-age=31536000, immutable",
  });
  return `https://objectstorage.${region}.oraclecloud.com/n/${namespaceName}/b/${bucketName}/o/${encodeURIComponent(objectName)}`;
}
