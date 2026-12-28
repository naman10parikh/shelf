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

  it("refuses a form that would outlive its signature", async () => {
    await expect(presign("upload", "--ttl", "2592000")).rejects.toThrow("at most 7 days");
  });
});

describe("presign keys", () => {
  it("refuses a key that would let the client pick the name, or that no link can open", async () => {
    await expect(presign("upload", "--key", "uploads/${filename}")).rejects.toThrow("client's file name");
    await expect(presign("upload", "--put", "--key", "a\nb/c.png")).rejects.toThrow("control characters");
    await expect(presign("upload", "--key", "")).rejects.toThrow("must not be empty");
    for (const sub of ["upload", "get"]) await expect(presign(sub, "--key", "./photo.png")).rejects.toThrow("browsers");
  });

  it("still signs a link to a name with two dots in it", async () => {
    await presign("get", "--key", "v1..2.pdf");
    expect(JSON.parse(out).url).toContain("/demo/v1..2.pdf?");
  });
});
