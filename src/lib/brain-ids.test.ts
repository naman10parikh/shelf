// brain-ids.test.ts — JTBD- and V- ids must open their own entry, not whatever a word search finds. The MCP tool
// (lib/brain.ts) and the CLI the cockpit runs (commands/explain.ts) must agree.

import { describe, it, expect, vi, afterEach } from "vitest";
import { Command } from "commander";
import { explain } from "./brain.js";
import { registerExplain } from "../commands/explain.js";

const CASES: [id: string, heading: string][] = [
  ["JTBD-1", "JTBD 1 —"],
  ["JTBD-3", "JTBD 3 —"],
  ["V-04", "V-04 —"],
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("explain by id", () => {
  it("opens the JTBD and V entries themselves", async () => {
    for (const [id, heading] of CASES) {
      expect(explain(id).section?.heading.startsWith(heading), `MCP: ${id}`).toBe(true);

      let out = "";
      const spy = vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
        out += String(chunk);
        return true;
      }) as unknown as typeof process.stdout.write);
      const program = new Command();
      registerExplain(program);
      await program.parseAsync(["explain", id], { from: "user" });
      spy.mockRestore();
      expect(out.startsWith(`# ${heading}`), `CLI: ${id}\n${out.slice(0, 200)}`).toBe(true);
    }
    // One V- entry only, not the ones after it.
    expect(explain("V-04").section?.body).toContain("botocore");
    expect(explain("V-04").section?.body).not.toContain("V-05");
  });
});
