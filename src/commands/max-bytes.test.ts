// max-bytes.test.ts: a cap written with a unit must be refused with a clear message, never read as its leading digits.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";
import { registerBrain } from "./brain.js";
import { registerEval } from "./eval.js";
import { registerGet } from "./get.js";
import { registerLifecycle } from "./lifecycle.js";
import { registerUpload } from "./upload.js";
import { registerValidate } from "./validate.js";

const FIXTURE = "eval/fixtures/hello.png";

beforeEach(() => {
  vi.spyOn(process.stdout, "write").mockImplementation((() => true) as unknown as typeof process.stdout.write);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function run(...args: string[]): Promise<void> {
  const program = new Command();
  for (const add of [registerBrain, registerEval, registerGet, registerLifecycle, registerUpload, registerValidate]) add(program);
  await program.parseAsync(args, { from: "user" });
}

describe("caps written with a unit", () => {
  it("are refused by upload and validate", async () => {
    await expect(run("upload", FIXTURE, "--bucket", "demo", "--max-bytes", "10MB")).rejects.toThrow("--max-bytes must be a whole number");
    await expect(run("validate", FIXTURE, "--max-bytes", "10MB")).rejects.toThrow("--max-bytes must be a whole number");
    await expect(run("validate", FIXTURE, "--max-pixels", "50MP")).rejects.toThrow("--max-pixels must be a whole number");
    await expect(run("validate", FIXTURE, "--max-ratio", "16:9")).rejects.toThrow("--max-ratio must be a plain number");
  });

  it("are refused by lifecycle, get, brain and eval", async () => {
    await expect(run("lifecycle", "set", "--bucket", "b", "--abort-after-days", "2w")).rejects.toThrow("--abort-after-days must be a whole number");
    await expect(run("get", "a.png", "--bucket", "b", "--ttl", "15m")).rejects.toThrow("--ttl must be a whole number");
    await expect(run("brain", "cors", "--limit", "1,000")).rejects.toThrow("--limit must be a whole number");
    await expect(run("eval", "--level", "4")).rejects.toThrow("--level must be 1, 2 or 3");
  });

  it("still work as plain numbers", async () => {
    await run("validate", FIXTURE, "--max-bytes", "1048576", "--max-pixels", "100");
    await expect(run("validate", FIXTURE, "--max-bytes", "1")).rejects.toThrow("exceeds max 1 bytes");
  });
});
