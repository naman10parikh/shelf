// cost.test.ts — `shelf cost estimate --provider` must never print one provider's bill under another's name.

import { describe, it, expect, vi, afterEach } from "vitest";
import { Command } from "commander";
import { registerCost } from "./cost.js";

afterEach(() => {
  vi.restoreAllMocks();
});

/** Run `cost estimate` for the README's example workload and return what it printed. */
async function estimate(provider: string): Promise<string> {
  let out = "";
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    out += String(chunk);
    return true;
  }) as unknown as typeof process.stdout.write);
  const program = new Command();
  registerCost(program);
  await program.parseAsync(
    ["cost", "estimate", "--egress-gb", "5000", "--storage-gb", "200", "--provider", provider],
    { from: "user" },
  );
  return out;
}

describe("cost estimate --provider", () => {
  it("prints the R2 bill for R2 in capitals", async () => {
    expect(await estimate("R2")).toContain("R2: $3.00/mo");
  });

  it("refuses a provider it has no prices for", async () => {
    await expect(estimate("b2")).rejects.toThrow("unknown provider 'b2'");
  });
});
