// upload-r2.test.ts: R2 does not support presigned POST forms, so an upload to R2 must go through a presigned PUT.
// Signing is local and the network is faked, so this runs offline.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { Command } from "commander";
import { S3Client } from "@aws-sdk/client-s3";
import { setJsonMode } from "../lib/output.js";
import { registerUpload } from "./upload.js";

const FIXTURE = "eval/fixtures/hello.png";
const size = readFileSync(FIXTURE).length;
let out = "";
let requests: Array<{ url: string; method?: string; headers?: Record<string, string>; body?: unknown }> = [];

beforeEach(() => {
  out = "";
  requests = [];
  vi.stubEnv("R2_ENDPOINT", "");
  vi.stubEnv("R2_ACCOUNT_ID", "acct");
  vi.stubEnv("R2_ACCESS_KEY_ID", "x");
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "x");
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    out += String(chunk);
    return true;
  }) as unknown as typeof process.stdout.write);
  // Like R2: a POST form is refused, a PUT is stored.
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { method?: string; headers?: Record<string, string>; body?: unknown }) => {
      requests.push({ url, ...init });
      return new Response(null, { status: init.method === "PUT" ? 200 : 501 });
    }),
  );
  vi.spyOn(S3Client.prototype, "send").mockImplementation((async () => ({ ContentLength: size })) as never);
  setJsonMode(true);
});

afterEach(() => {
  setJsonMode(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function upload(): Promise<void> {
  const program = new Command();
  registerUpload(program);
  await program.parseAsync(["upload", FIXTURE, "--bucket", "demo", "--key", "a.png"], { from: "user" });
}

describe("shelf upload transport", () => {
  it("uses a presigned PUT with the signed type on R2", async () => {
    vi.stubEnv("S3_ENDPOINT", "");
    await upload();
    expect(requests.map((r) => r.method)).toEqual(["PUT"]);
    expect(requests[0]?.url).toContain("X-Amz-Signature=");
    expect(requests[0]?.headers).toEqual({ "Content-Type": "image/png" });
    expect((requests[0]?.body as Uint8Array).length).toBe(size);
    expect(JSON.parse(out)).toMatchObject({ ok: true, backend: "r2", key: "a.png", serverBytes: size });
  });

  it("keeps the size-bounded POST form everywhere else", async () => {
    vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
    await expect(upload()).rejects.toThrow("HTTP 501");
    expect(requests.map((r) => r.method)).toEqual(["POST"]);
  });
});
