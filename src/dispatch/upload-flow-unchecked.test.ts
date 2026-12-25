// upload-flow-unchecked.test.ts: when a check after the upload cannot run, the error must say that the object may
// still be in the bucket. The signing is real. Only the HTTP round trips are faked.

import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { S3Client } from "@aws-sdk/client-s3";
import { runUploadFlow } from "./upload-flow.js";
import type { ResolvedTarget } from "../lib/presigner.js";

const FIXTURE = "eval/fixtures/hello.png"; // a real 1x1 PNG

function mockTarget(): ResolvedTarget {
  const client = new S3Client({
    region: "us-east-1",
    endpoint: "http://localhost:9000",
    forcePathStyle: true,
    credentials: { accessKeyId: "minioadmin", secretAccessKey: "minioadmin" },
  });
  return { backend: "minio", region: "us-east-1", endpoint: "http://localhost:9000", client };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("upload flow: a check that cannot run", () => {
  it("says the object may still be in the bucket when HEAD fails, and does not delete it", async () => {
    const target = mockTarget();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    const sendSpy = vi.spyOn(target.client, "send").mockImplementation((async () => {
      throw new Error("socket hang up");
    }) as unknown as typeof target.client.send);

    const result = await runUploadFlow(FIXTURE, { bucket: "b", target });

    expect(result.ok).toBe(false);
    expect(result.failedStage).toBe("head");
    expect(result.error).toContain("socket hang up");
    expect(result.error).toContain("may still be in the bucket");
    expect(sendSpy).toHaveBeenCalledTimes(1); // the HEAD only, no DELETE
  });

  it("says the object may still be in the bucket when the signed GET fails, and does not delete it", async () => {
    const target = mockTarget();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { method?: string }) =>
        init?.method === "POST" ? new Response(null, { status: 204 }) : new Response("busy", { status: 503 }),
      ),
    );
    const sendSpy = vi.spyOn(target.client, "send").mockImplementation((async () => ({
      ContentLength: readFileSync(FIXTURE).length,
    })) as unknown as typeof target.client.send);

    const result = await runUploadFlow(FIXTURE, { bucket: "b", target });

    expect(result.ok).toBe(false);
    expect(result.failedStage).toBe("validate");
    expect(result.error).toContain("503");
    expect(result.error).toContain("may still be in the bucket");
    expect(sendSpy).toHaveBeenCalledTimes(1); // the HEAD only, no DELETE
  });
});
