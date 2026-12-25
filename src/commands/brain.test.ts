// brain.test.ts — `shelf brain` must print hits whose heading carries no node ID (the engine returns node: null).

import { describe, it, expect, vi, afterEach } from "vitest";
import { Command } from "commander";
import { registerBrain } from "./brain.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("brain", () => {
  it("prints a section that has no node ID", async () => {
    let out = "";
    vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
      out += String(chunk);
      return true;
    }) as unknown as typeof process.stdout.write);
    const program = new Command();
    registerBrain(program);

    await program.parseAsync(["brain", "source coverage check every raw file feeds at least one node"], {
      from: "user",
    });

    expect(out).toContain("Source-coverage check");
  });
});
