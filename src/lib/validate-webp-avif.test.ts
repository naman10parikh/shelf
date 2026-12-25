// validate-webp-avif.test.ts: WebP and AVIF are allowed by default, so the pixel and ratio caps must cover them too.
// The files are built here from header bytes. No fixture, no network.

import { describe, it, expect } from "vitest";
import { validateBytes } from "./validate.js";

/** A WebP with one chunk of the given type, and 10 bytes of chunk data for the caller to fill (from offset 20). */
function webp(chunk: string, fill: (b: Buffer) => void): Buffer {
  const b = Buffer.alloc(30);
  b.write("RIFF", 0, "latin1");
  b.writeUInt32LE(22, 4);
  b.write("WEBP", 8, "latin1");
  b.write(chunk, 12, "latin1");
  b.writeUInt32LE(10, 16);
  fill(b);
  return b;
}

const vp8x = (w: number, h: number): Buffer =>
  webp("VP8X", (b) => {
    b.writeUIntLE(w - 1, 24, 3);
    b.writeUIntLE(h - 1, 27, 3);
  });
const vp8l = (w: number, h: number): Buffer =>
  webp("VP8L", (b) => {
    b[20] = 0x2f;
    b.writeUInt32LE((w - 1) + (h - 1) * 16384, 21);
  });
const vp8 = (w: number, h: number): Buffer =>
  webp("VP8 ", (b) => {
    b.writeUIntBE(0x9d012a, 23, 3);
    b.writeUInt16LE(w, 26);
    b.writeUInt16LE(h, 28);
  });

function box(type: string, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0);
  head.write(type, 4, "latin1");
  return Buffer.concat([head, body]);
}

function ispe(w: number, h: number): Buffer {
  const b = Buffer.alloc(12);
  b.writeUInt32BE(w, 4);
  b.writeUInt32BE(h, 8);
  return box("ispe", b);
}

const ftyp = box("ftyp", Buffer.from("avif", "latin1"), Buffer.alloc(4), Buffer.from("avifmif1", "latin1"));
const avif = (...sizes: Buffer[]): Buffer =>
  Buffer.concat([ftyp, box("meta", Buffer.alloc(4), box("iprp", box("ipco", ...sizes)))]);

describe("pixel and ratio caps on WebP and AVIF", () => {
  const huge: [string, Buffer][] = [
    ["WebP VP8X", vp8x(20000, 20000)],
    ["WebP VP8L", vp8l(16000, 16000)],
    ["WebP VP8", vp8(16000, 16000)],
    ["AVIF", avif(ispe(20000, 20000))],
    ["AVIF with a small thumbnail first", avif(ispe(64, 64), ispe(20000, 20000))],
  ];
  for (const [name, bytes] of huge) {
    it(`refuses a pixel flood: ${name}`, async () => {
      const r = await validateBytes(bytes);
      expect(r.ok).toBe(false);
      expect(r.reasons.join()).toContain("px cap");
    });
  }

  const normal: [string, Buffer][] = [
    ["WebP VP8X", vp8x(640, 480)],
    ["WebP VP8L", vp8l(640, 480)],
    ["WebP VP8", vp8(640, 480)],
    ["AVIF", avif(ispe(640, 480))],
  ];
  for (const [name, bytes] of normal) {
    it(`accepts a normal size and reports it: ${name}`, async () => {
      const r = await validateBytes(bytes);
      expect(r.reasons).toEqual([]);
      expect([r.width, r.height]).toEqual([640, 480]);
    });
  }

  it("refuses a strip image by its ratio", async () => {
    const r = await validateBytes(vp8x(10000, 10));
    expect(r.ok).toBe(false);
    expect(r.reasons.join()).toContain("aspect ratio");
  });

  it("says so when the size cannot be read, and does not pass the file", async () => {
    for (const bytes of [ftyp, webp("JUNK", () => undefined)]) {
      const r = await validateBytes(bytes);
      expect(r.ok).toBe(false);
      expect(r.reasons.join()).toContain("could not read the pixel size");
    }
  });
});
