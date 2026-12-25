// upload-type.test.ts — an upload with no --content-type must still send the detected type, or the bucket
// stores the object with its default type. The network is faked, so this runs with no Docker.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { S3Client } from "@aws-sdk/client-s3";
import { Command } from "commander";
import { registerUpload } from "./upload.js";

const FIXTURE = "eval/fixtures/hello.png";

beforeEach(() => {
  vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
  vi.stubEnv("S3_ACCESS_KEY_ID", "minioadmin");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "minioadmin");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("upload without --content-type", () => {
  it("signs and sends the type found by magic bytes", async () => {
    let contentType: unknown = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: FormData }) => {
        contentType = init.body.get("Content-Type");
        return new Response(null, { status: 204 });
      }),
    );
    vi.spyOn(S3Client.prototype, "send").mockImplementation((async () => ({
      ContentLength: readFileSync(FIXTURE).length,
    })) as unknown as typeof S3Client.prototype.send);

    const program = new Command();
    registerUpload(program);
    await program.parseAsync(["upload", FIXTURE, "--bucket", "demo"], { from: "user" });

    expect(contentType).toBe("image/png");
  });
});
