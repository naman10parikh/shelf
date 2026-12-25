// upload-json.test.ts: in --json mode a failed command prints exactly one JSON object, and it carries the error code.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";
import { setJsonMode } from "../lib/output.js";
import { registerUpload } from "./upload.js";
import { registerValidate } from "./validate.js";

const FAKE = "eval/fixtures/fake.png"; // HTML renamed .png, refused by the local check
let out = "";

beforeEach(() => {
  out = "";
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    out += String(chunk);
    return true;
  }) as unknown as typeof process.stdout.write);
  setJsonMode(true);
});

afterEach(() => {
  setJsonMode(false);
  vi.restoreAllMocks();
});

async function run(...args: string[]): Promise<void> {
  const program = new Command();
  registerUpload(program);
  registerValidate(program);
  await program.parseAsync(args, { from: "user" });
}

describe("a failure in --json mode", () => {
  it("prints the error and its code for upload", async () => {
    await expect(run("upload", FAKE, "--bucket", "demo")).rejects.toThrow("rejected by local validation");
    const printed = JSON.parse(out);
    expect(printed).toMatchObject({ ok: false, code: "VALIDATION_FAILED" });
    expect(printed.error).toContain("rejected by local validation");
  });

  it("adds nothing after the verdict validate already printed", async () => {
    await expect(run("validate", FAKE)).rejects.toThrow("validation failed");
    expect(JSON.parse(out)).toMatchObject({ file: FAKE, ok: false });
  });
});
