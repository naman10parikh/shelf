// max-bytes.test.ts: a cap written with a unit must be refused with a clear message, never read as its leading digits.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";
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
  registerUpload(program);
  registerValidate(program);
  await program.parseAsync(args, { from: "user" });
}

describe("caps written with a unit", () => {
  it("are refused by upload and validate", async () => {
    await expect(run("upload", FIXTURE, "--bucket", "demo", "--max-bytes", "10MB")).rejects.toThrow("--max-bytes must be a whole number");
    await expect(run("validate", FIXTURE, "--max-bytes", "10MB")).rejects.toThrow("--max-bytes must be a whole number");
    await expect(run("validate", FIXTURE, "--max-pixels", "50MP")).rejects.toThrow("--max-pixels must be a whole number");
  });

  it("still work as plain numbers", async () => {
    await run("validate", FIXTURE, "--max-bytes", "1048576", "--max-pixels", "100");
    await expect(run("validate", FIXTURE, "--max-bytes", "1")).rejects.toThrow("exceeds max 1 bytes");
  });
});
