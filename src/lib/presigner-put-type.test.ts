// presigner-put-type.test.ts: the signedHeaders a presigned PUT returns must match what the URL really signs (S7).

import { describe, it, expect } from "vitest";
import { S3Client } from "@aws-sdk/client-s3";
import { presignPut, type ResolvedTarget } from "./presigner.js";

const target: ResolvedTarget = {
  backend: "minio",
  region: "us-east-1",
  endpoint: "http://localhost:9000",
  client: new S3Client({
    region: "us-east-1",
    endpoint: "http://localhost:9000",
    forcePathStyle: true,
    credentials: { accessKeyId: "minioadmin", secretAccessKey: "minioadmin" },
  }),
};

function signedNames(url: string): string[] {
  return (new URL(url).searchParams.get("X-Amz-SignedHeaders") ?? "").split(";");
}

describe("presignPut", () => {
  it("signs the Content-Type it reports as signed", async () => {
    const r = await presignPut({ target, bucket: "b", key: "a.png", contentType: "image/png", ttlSeconds: 60 });
    expect(r.signedHeaders).toEqual({ "Content-Type": "image/png" });
    expect(signedNames(r.url)).toContain("content-type");
  });

  it("signs no Content-Type when none was asked for", async () => {
    const r = await presignPut({ target, bucket: "b", key: "a.png", ttlSeconds: 60 });
    expect(r.signedHeaders).toEqual({});
    expect(signedNames(r.url)).not.toContain("content-type");
  });
});
