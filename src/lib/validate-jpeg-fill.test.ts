// validate-jpeg-fill.test.ts: a JPEG may carry fill bytes or length-less markers before its frame header. The
// pixel cap must still see the real dimensions (P-11).

import { describe, it, expect } from "vitest";
import { validateBytes } from "./validate.js";

/** SOI, then `before`, then an SOF0 header for a 50000 x 50000 image, then padding. */
function hugeJpeg(before: number[]): Buffer {
  const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08, 0xc3, 0x50, 0xc3, 0x50, 0x03];
  return Buffer.concat([Buffer.from([0xff, 0xd8, ...before, ...sof0]), Buffer.alloc(64)]);
}

describe("JPEG pixel cap", () => {
  it.each([
    ["no padding", []],
    ["one fill byte", [0xff]],
    ["three fill bytes", [0xff, 0xff, 0xff]],
    ["a TEM marker, which has no length", [0xff, 0x01]],
  ])("rejects a 50000 x 50000 JPEG with %s before the frame header", async (_name, before) => {
    const result = await validateBytes(hugeJpeg(before as number[]));
    expect(result.detectedType).toBe("jpg");
    expect(result.width).toBe(50_000);
    expect(result.height).toBe(50_000);
    expect(result.ok).toBe(false);
  });
});
