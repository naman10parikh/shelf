// upload-key.test.ts: `shelf upload` must name the object after the type it detected, not after the user's extension.
// The signing is real. Only the HTTP round trips are faked, so this needs no network and no key.

import { describe, it, expect, vi, afterEach } from "vitest";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { S3Client } from "@aws-sdk/client-s3";
import { registerUpload } from "./upload.js";

const FIXTURE = "eval/fixtures/hello.png"; // a real 1x1 PNG
const dir = mkdtempSync(join(tmpdir(), "shelf-upload-key-"));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("shelf upload: random key", () => {
  it("gives a PNG named photo.html a .png key", async () => {
    const file = join(dir, "photo.html");
    copyFileSync(FIXTURE, file);
    vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
    vi.stubEnv("S3_ACCESS_KEY_ID", "x");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "x");

    let sentKey = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: FormData }) => {
        sentKey = String(init.body.get("key"));
        return new Response(null, { status: 204 });
      }),
    );
    vi.spyOn(S3Client.prototype, "send").mockImplementation((async () => ({
      ContentLength: readFileSync(FIXTURE).length,
    })) as unknown as typeof S3Client.prototype.send);

    const program = new Command();
    registerUpload(program);
    await program.parseAsync(["node", "shelf", "upload", file, "--bucket", "demo"]);

    expect(sentKey.startsWith("incoming/")).toBe(true);
    expect(sentKey.endsWith(".png"), `key was ${sentKey}`).toBe(true);
  });
});
