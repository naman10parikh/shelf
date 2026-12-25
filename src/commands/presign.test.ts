// presign.test.ts — a size or a time with a unit must be refused, never signed as its leading digits. Signing is
// local, so this runs with no network.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";
import { setJsonMode } from "../lib/output.js";
import { registerPresign } from "./presign.js";

let out = "";

beforeEach(() => {
  out = "";
  vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
  vi.stubEnv("S3_ACCESS_KEY_ID", "x");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "x");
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

async function presign(sub: string, ...flags: string[]): Promise<void> {
  const program = new Command();
  registerPresign(program);
  await program.parseAsync(["presign", sub, "--bucket", "demo", "--key", "a.png", ...flags], { from: "user" });
}

describe("presign numbers", () => {
  it("refuses a size or a time written with a unit", async () => {
    await expect(presign("upload", "--max-bytes", "5MB")).rejects.toThrow("--max-bytes must be a whole number");
    await expect(presign("upload", "--ttl", "15m")).rejects.toThrow("--ttl must be a whole number");
    await expect(presign("get", "--ttl", "15m")).rejects.toThrow("--ttl must be a whole number");
    expect(out).toBe("");
  });

  it("signs plain numbers as given", async () => {
    await presign("upload", "--max-bytes", "5000000", "--ttl", "60");
    const policy = JSON.parse(out);
    expect(policy.conditions[0]).toEqual(["content-length-range", 0, 5000000]);
    expect(policy.expiresInSeconds).toBe(60);
  });
});
