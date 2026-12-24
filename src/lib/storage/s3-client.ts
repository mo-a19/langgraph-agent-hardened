import { S3Client } from "@aws-sdk/client-s3";

let client: S3Client | undefined;

/**
 * S3 client for VersityGW (development) or AWS S3/Cloudflare R2 (production). Created on first
 * use, so the chat works without file storage; only uploads need it.
 */
export function getS3Client(): S3Client {
  if (client) return client;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) {
    throw new Error("File storage is not set up: set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY.");
  }
  client = new S3Client({
    endpoint: process.env.S3_ENDPOINT || undefined,
    region: process.env.S3_REGION || "us-east-1",
    credentials: { accessKeyId, secretAccessKey },
    // CRITICAL: must be true for VersityGW, false for AWS S3
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  });
  return client;
}

export const BUCKET_NAME = process.env.S3_BUCKET_NAME || "uploads";
