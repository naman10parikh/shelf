// block-storage-footguns.test.ts — the gate must still block when it is started through a symlinked path
// (a clone under /tmp on macOS, a linked plugin folder). Runs the real hook as a child process.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HOOKS_DIR = dirname(fileURLToPath(import.meta.url));
// Built from parts so this file does not itself contain the footgun the hook blocks.
const FOOTGUN = `putObject({ ${["ACL", "'public-read'"].join(": ")} })`;

let dir = "";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "shelf-hook-"));
  symlinkSync(HOOKS_DIR, join(dir, "hooks"), "dir");
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function runHook(content: string): { status: number | null; stdout: string } {
  const proc = spawnSync(process.execPath, [join(dir, "hooks", "block-storage-footguns.js")], {
    encoding: "utf8",
    input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: "src/a.ts", content } }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, // the block log goes to the temp folder
  });
  return { status: proc.status, stdout: proc.stdout };
}

describe("block-storage-footguns started through a symlink", () => {
  it("still blocks a footgun", () => {
    const r = runHook(FOOTGUN);
    expect(r.status).toBe(2);
    expect(r.stdout).toContain("deny");
  });

  it("still allows clean code", () => {
    const r = runHook("const answer = 42;");
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("{}");
  });
});
