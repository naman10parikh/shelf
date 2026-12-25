// validate-caps.test.ts: a cap that is not a number must reject the file, never switch the cap off.

import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { validateBytes } from "./validate.js";

const FIXTURE = "eval/fixtures/hello.png";

describe("validateBytes caps", () => {
  it("accepts the fixture with the default caps", async () => {
    expect((await validateBytes(await readFile(FIXTURE))).ok).toBe(true);
  });

  for (const cap of ["maxBytes", "maxPixels", "maxRatio"] as const) {
    it(`rejects when ${cap} is NaN`, async () => {
      const result = await validateBytes(await readFile(FIXTURE), { [cap]: Number.parseInt("", 10) });
      expect(result.ok).toBe(false);
      expect(result.reasons.join(" ")).toContain(cap);
    });
  }
});
