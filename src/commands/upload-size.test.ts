// upload-size.test.ts — an upload whose stored size is not the local size must fail, never report ok. The
// network is faked, so this runs with no Docker.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { S3Client } from "@aws-sdk/client-s3";
import { Command } from "commander";
import { registerUpload } from "./upload.js";
import { runUploadFlow } from "../dispatch/upload-flow.js";

const FIXTURE = "eval/fixtures/hello.png";

beforeEach(() => {
  vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
  vi.stubEnv("S3_ACCESS_KEY_ID", "minioadmin");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "minioadmin");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
  vi.spyOn(S3Client.prototype, "send").mockImplementation((async () => ({
    ContentLength: 10,
  })) as unknown as typeof S3Client.prototype.send);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("stored size differs from local size", () => {
  it("shelf upload fails", async () => {
    const program = new Command();
    registerUpload(program);
    await expect(
      program.parseAsync(["upload", FIXTURE, "--bucket", "demo", "--key", "a.png"], { from: "user" }),
    ).rejects.toThrow(/server size 10 != local size/);
  });

  it("the upload flow stops at the head stage", async () => {
    const result = await runUploadFlow(FIXTURE, { bucket: "demo" });
    expect(result.ok).toBe(false);
    expect(result.failedStage).toBe("head");
    expect(result.error).toContain("size mismatch");
  });
});
