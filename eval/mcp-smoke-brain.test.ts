// mcp-smoke-brain.test.ts — the MCP smoke check must fail when search_brain fails, not only when presign does.
// The smoke script starts dist/mcp/server.js from its working folder, so a stub server in a temp folder is enough.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SMOKE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "mcp-smoke.mjs");
const STUB = `
const names = ["presign_upload", "presign_get", "validate_file", "set_lifecycle", "find_orphans", "estimate_cost", "pick_backend", "explain_pitfall", "search_brain"];
const presign = { url: "http://x", fields: {}, conditions: [["content-length-range", 0, 1]], backend: "minio" };
const brain = process.env.STUB_BRAIN_OK ? { results: [{ node: "P-01" }] } : { ok: false, error: "brain search failed" };
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  let result = {};
  if (m.method === "initialize") {
    result = { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "stub", version: "0" } };
  } else if (m.method === "tools/list") {
    result = { tools: names.map((name) => ({ name, inputSchema: { type: "object" } })) };
  } else if (m.method === "tools/call") {
    const payload = m.params.name === "search_brain" ? brain : presign;
    result = { content: [{ type: "text", text: JSON.stringify(payload) }], isError: payload.ok === false };
  }
  console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }));
});
`;

let dir = "";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "shelf-smoke-"));
  mkdirSync(join(dir, "dist", "mcp"), { recursive: true });
  writeFileSync(join(dir, "dist", "mcp", "server.js"), STUB);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function smoke(brainOk: string) {
  return spawnSync(process.execPath, [SMOKE], { cwd: dir, encoding: "utf8", env: { ...process.env, STUB_BRAIN_OK: brainOk } });
}

describe("mcp-smoke", () => {
  it("fails when search_brain fails", () => {
    const res = smoke("");
    expect(res.stdout).not.toContain("C1 SMOKE: PASS");
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("search_brain returned no hits");
  }, 30_000);

  it("still passes when both tools answer", () => {
    const res = smoke("1");
    expect(res.stdout).toContain("C1 SMOKE: PASS");
    expect(res.status).toBe(0);
  }, 30_000);
});
