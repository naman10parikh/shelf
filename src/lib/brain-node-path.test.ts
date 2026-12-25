// brain-node-path.test.ts — brain search must work when node is not on PATH (a client that starts us by full path).

import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { Command } from "commander";
import { searchBrain } from "./brain.js";
import { registerExplain } from "../commands/explain.js";

const oldPath = process.env.PATH;

beforeAll(() => {
  process.env.PATH = "/nonexistent-shelf-test";
});

afterAll(() => {
  process.env.PATH = oldPath;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("brain search with no node on PATH", () => {
  it("still finds hits from the library and from `shelf explain`", async () => {
    let out = "";
    vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
      out += String(chunk);
      return true;
    }) as unknown as typeof process.stdout.write);
    const program = new Command();
    registerExplain(program);
    await program.parseAsync(["explain", "presigned", "put", "size", "limit"], { from: "user" });
    vi.restoreAllMocks();

    expect(out).toContain("closest match");
    expect(searchBrain("presigned put size limit", 3).length).toBeGreaterThan(0);
  });
});
