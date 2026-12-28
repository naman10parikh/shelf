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

describe("pictures that hide their real size", () => {
  const ihdr = (size: string): string => `0000000d49484452${size}080600000000000000`;
  const png = (...sizes: string[]): string => `89504e470d0a1a0a${sizes.map(ihdr).join("")}`;
  const [tiny, huge] = ["0000000100000001", "0000271000002710"]; // 1 x 1, and 10,000 x 10,000: twice the default cap

  it.each([
    ["a JPEG cut off after 3 bytes", "ffd8ff"],
    ["a JPEG with an empty segment before its size", "ffd8ffe50000ffc0001108271027100301110000000000"],
    ["a PNG with a small size before the real one", png(tiny, huge)],
    ["a GIF with a frame larger than its screen", "474946383961010001000000002c00000000102710270002003b"],
    ["an animated PNG, when that type is allowed", `${png(huge)}000000086163544c000000000000000000000000`],
  ])("refuses %s", async (_name, hex) => {
    const result = await validateBytes(Buffer.from(hex, "hex"), { allow: ["jpg", "png", "apng", "gif"] });
    expect(result.reasons.join()).toMatch(/could not read the pixel size|px cap/);
    expect(result.ok).toBe(false);
  });

  it("refuses a type it cannot measure only when the caller named a cap", async () => {
    const bmp = Buffer.from("424d", "hex");
    expect((await validateBytes(bmp, { allow: ["bmp"], maxPixels: 1000 })).ok).toBe(false);
    expect((await validateBytes(bmp, { allow: ["bmp"] })).ok).toBe(true);
  });

  it("gives a reason for a PNG cut off after 12 bytes, and does not throw", async () => {
    const result = await validateBytes(Buffer.from(png(tiny).slice(0, 24), "hex"));
    expect(result.reasons.join()).toContain("could not determine file type");
  });
});
