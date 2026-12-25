// explain.test.ts — a V id must open its own entry, in the CLI and in the library the MCP server uses.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";
import { setJsonMode } from "../lib/output.js";
import { explain } from "../lib/brain.js";
import { registerExplain } from "./explain.js";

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

describe("explain V-12", () => {
  it("the CLI prints that entry and only that entry", async () => {
    const program = new Command();
    registerExplain(program);
    await program.parseAsync(["explain", "V-12"], { from: "user" });
    const found = JSON.parse(out);
    expect(found.heading).toMatch(/^V-12 — Does the Cloudflare R2 MCP expose/);
    expect(found.body).toContain("inspect the MCP's tool list");
    expect(found.body).not.toContain("V-13");
  });

  it("the library finds the same entry, in either case", () => {
    expect(explain("v-12").section?.heading).toMatch(/^V-12 — Does the Cloudflare R2 MCP expose/);
    expect(explain("V-12").section?.body).toContain("inspect the MCP's tool list");
  });
});
