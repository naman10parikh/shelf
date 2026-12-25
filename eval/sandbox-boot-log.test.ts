// sandbox-boot-log.test.ts — a sandbox boot that passes must count as an ok run in runs-view.
// Runs a copy of boot.mjs in a temp folder with a stub CLI: no key, no .env, and the real run log is untouched.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STUB_CLI = `
const ok = process.argv[3].includes("hello");
console.log(JSON.stringify({ ok }));
process.exit(ok ? 0 : 1);
`;

let dir = "";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "shelf-boot-log-"));
  mkdirSync(join(dir, "sandbox"));
  mkdirSync(join(dir, "dist"));
  copyFileSync(join(REPO, "sandbox", "boot.mjs"), join(dir, "sandbox", "boot.mjs"));
  writeFileSync(join(dir, "dist", "index.js"), STUB_CLI);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("sandbox boot telemetry", () => {
  it("counts a passing boot as one ok run", () => {
    const boot = spawnSync(process.execPath, [join(dir, "sandbox", "boot.mjs")], {
      encoding: "utf8",
      env: { ...process.env, E2B_API_KEY: "" },
    });
    expect(boot.status, boot.stderr).toBe(0);

    const view = execFileSync(
      process.execPath,
      [join(REPO, "scripts", "runs-view.mjs"), "--json", "--file", join(dir, "logs", "runs.jsonl")],
      { encoding: "utf8" },
    );
    const summary = JSON.parse(view) as { ok: number; fail: number; commands: { command: string; maxMs: number }[] };
    expect(summary.fail).toBe(0);
    expect(summary.ok).toBe(1);
    expect(summary.commands[0]?.command).toBe("sandbox-boot");
    expect(summary.commands[0]?.maxMs).toBeGreaterThan(0);
  }, 30_000);
});
