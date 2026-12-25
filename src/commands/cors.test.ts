// cors.test.ts — `shelf cors check` may say "not configured" only when the bucket says so. The S3 client's
// send is faked, so this runs with no network and no Docker.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";
import { S3Client } from "@aws-sdk/client-s3";
import { setJsonMode } from "../lib/output.js";
import { registerCors } from "./cors.js";

let out = "";

beforeEach(() => {
  out = "";
  vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    out += String(chunk);
    return true;
  }) as unknown as typeof process.stdout.write);
  setJsonMode(true);
});

afterEach(() => {
  setJsonMode(false);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Run `cors check` against a bucket whose CORS read fails with the named error. */
async function checkWithReadError(name: string): Promise<void> {
  vi.spyOn(S3Client.prototype, "send").mockImplementation((async () => {
    throw Object.assign(new Error(name), { name });
  }) as unknown as typeof S3Client.prototype.send);
  const program = new Command();
  registerCors(program);
  await program.parseAsync(["cors", "check", "--bucket", "demo"], { from: "user" });
}

describe("cors check", () => {
  it("fails when the CORS rules cannot be read", async () => {
    await expect(checkWithReadError("AccessDenied")).rejects.toThrow("AccessDenied");
    expect(out).not.toContain("corsConfigured");
  });

  it("reports not configured when the bucket has no CORS rules", async () => {
    await checkWithReadError("NoSuchCORSConfiguration");
    expect(JSON.parse(out).corsConfigured).toBe(false);
  });
});
