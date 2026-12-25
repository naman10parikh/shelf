// upload-flow-local-check.test.ts: a bad file must be refused before the upload. Otherwise it overwrites the object
// already under that key, and the later rejection deletes it. Only the HTTP round trips are faked.

import { describe, it, expect, vi, afterEach } from "vitest";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { S3Client } from "@aws-sdk/client-s3";
import { runUploadFlow } from "./upload-flow.js";
import type { ResolvedTarget } from "../lib/presigner.js";

function mockTarget(): ResolvedTarget {
  const client = new S3Client({
    region: "us-east-1",
    endpoint: "http://localhost:9000",
    forcePathStyle: true,
    credentials: { accessKeyId: "minioadmin", secretAccessKey: "minioadmin" },
  });
  return { backend: "minio", region: "us-east-1", endpoint: "http://localhost:9000", client };
}

/** A fake bucket: POST is accepted, and HEAD and GET give back the given file. */
function fakeBucket(target: ResolvedTarget, file: string) {
  const bytes = readFileSync(file);
  const fetchSpy = vi.fn(async (_url: string, init?: { method?: string }) =>
    init?.method === "POST"
      ? new Response(null, { status: 204 })
      : new Response(new Uint8Array(bytes), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchSpy);
  const sendSpy = vi
    .spyOn(target.client, "send")
    .mockImplementation((async () => ({ ContentLength: bytes.length })) as unknown as typeof target.client.send);
  return { fetchSpy, sendSpy };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("upload flow: local check before the upload", () => {
  it("does not touch the object under an existing key when the new file is bad", async () => {
    const target = mockTarget();
    const { fetchSpy, sendSpy } = fakeBucket(target, "eval/fixtures/fake.png");

    const result = await runUploadFlow("eval/fixtures/fake.png", { bucket: "b", key: "avatars/good.png", target });

    expect(result.ok).toBe(false);
    expect(result.failedStage).toBe("validate");
    expect(result.error).toContain("HTML");
    expect(fetchSpy).not.toHaveBeenCalled(); // no upload, so no overwrite
    expect(sendSpy).not.toHaveBeenCalled(); // no delete
  });

  it("names the random key after the detected type, not the user's extension", async () => {
    const dir = mkdtempSync(join(tmpdir(), "shelf-flow-key-"));
    try {
      const file = join(dir, "photo.html");
      copyFileSync("eval/fixtures/hello.png", file);
      const target = mockTarget();
      fakeBucket(target, file);

      const result = await runUploadFlow(file, { bucket: "b", target });

      expect(result.ok).toBe(true);
      expect(result.key.startsWith("incoming/")).toBe(true);
      expect(result.key.endsWith(".png"), `key was ${result.key}`).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
