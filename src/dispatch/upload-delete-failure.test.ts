// upload-delete-failure.test.ts: a rejected object whose delete fails must be reported as still in the bucket, never
// as deleted. The network is faked (fetch + the S3 client's send), so this runs with no Docker.

import { describe, it, expect, vi, afterEach } from "vitest";
import { Command } from "commander";
import { S3Client } from "@aws-sdk/client-s3";
import { registerUpload } from "../commands/upload.js";
import { runUploadFlow } from "./upload-flow.js";
import type { ResolvedTarget } from "../lib/presigner.js";

const FIXTURE = "eval/fixtures/hello.png";

function target(): ResolvedTarget {
  const client = new S3Client({
    region: "us-east-1",
    endpoint: "http://localhost:9000",
    forcePathStyle: true,
    credentials: { accessKeyId: "minioadmin", secretAccessKey: "minioadmin" },
  });
  return { backend: "minio", region: "us-east-1", endpoint: "http://localhost:9000", client };
}

/** HEAD answers `size`; every DELETE is refused. */
function refuseDeletes(size: number): void {
  vi.spyOn(S3Client.prototype, "send").mockImplementation((async (cmd: { constructor: { name: string } }) => {
    if (cmd.constructor.name === "HeadObjectCommand") return { ContentLength: size };
    throw new Error("AccessDenied");
  }) as unknown as typeof S3Client.prototype.send);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a failed delete is never reported as deleted", () => {
  it("upload flow, oversize object", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    refuseDeletes(999_999_999);

    const result = await runUploadFlow(FIXTURE, { bucket: "demo", target: target() });

    expect(result.failedStage).toBe("head");
    expect(result.error).toContain("still in the bucket: AccessDenied");
    expect(result.error).not.toContain("object deleted");
  });

  it("upload flow, stored bytes that fail validation", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { method?: string }) =>
        init?.method === "POST"
          ? new Response(null, { status: 204 })
          : new Response("<html><script>1</script></html>", { status: 200 }),
      ),
    );
    refuseDeletes(70); // the size of the fixture, so the HEAD stage passes and the validate stage is reached

    const result = await runUploadFlow(FIXTURE, { bucket: "demo", target: target() });

    expect(result.failedStage).toBe("validate");
    expect(result.error).toContain("still in the bucket: AccessDenied");
    expect(result.error).not.toContain("object deleted");
  });

  it("shelf upload, oversize object", async () => {
    vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    refuseDeletes(999_999_999);
    const program = new Command();
    registerUpload(program);

    await expect(program.parseAsync(["node", "shelf", "upload", FIXTURE, "--bucket", "demo"])).rejects.toThrow(
      "still in the bucket: AccessDenied",
    );
  });
});
