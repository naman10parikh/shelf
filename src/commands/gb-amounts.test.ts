// gb-amounts.test.ts — an amount of GB that is not a plain number must be refused, never read as its first digits.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";
import { registerCost } from "./cost.js";
import { registerMigrate } from "./migrate.js";

let out = "";

beforeEach(() => {
  out = "";
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    out += String(chunk);
    return true;
  }) as unknown as typeof process.stdout.write);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function run(...args: string[]): Promise<void> {
  const program = new Command();
  registerCost(program);
  registerMigrate(program);
  await program.parseAsync(args, { from: "user" });
}

describe("amounts of GB", () => {
  it("cost estimate refuses 5,000 and a word", async () => {
    await expect(run("cost", "estimate", "--egress-gb", "5,000", "--storage-gb", "200")).rejects.toThrow("'5,000' is not");
    await expect(run("cost", "estimate", "--egress-gb", "10", "--storage-gb", "lots")).rejects.toThrow("'lots' is not");
    expect(out).toBe("");
  });

  it("migrate plan refuses 450,000 and budgets 450000", async () => {
    const plan = ["migrate", "plan", "--from", "s3:a", "--to", "r2:b", "--storage-gb"];
    await expect(run(...plan, "450,000")).rejects.toThrow("'450,000' is not");
    await run(...plan, "450000");
    expect(out).toContain("one-time exit egress: $40500");
  });
});
