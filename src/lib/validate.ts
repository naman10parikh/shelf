// validate.ts — the upload validation pipeline (O-02 / O-10 / O-13; P-07 / P-09 / P-11; S4 / S5 / S15).
//
// "Validate the file" is NOT "check the extension". The senior move (O-13) caps what the file DOES to
// your machine: type by MAGIC BYTES (not the client header/extension — P-07), and resource-consumption
// (size, pixel dimensions, ratio). SVG is an XML DOCUMENT, not an image, so it is REFUSED from untrusted
// users (O-10 / P-09 / S5). This is the load-bearing reject in the acceptance test (fake.png, evil.svg).

import { fileTypeFromBuffer } from "file-type";

/** Default image allowlist (the common safe raster set). SVG is deliberately absent (O-10). */
export const DEFAULT_ALLOW = ["jpg", "jpeg", "png", "gif", "webp", "avif"];

export interface ValidateOptions {
  /** Allowed extension/type tokens (e.g. ["png","jpg"]). Defaults to DEFAULT_ALLOW. */
  allow?: string[];
  /** Max raw byte size. */
  maxBytes?: number;
  /** Max total pixels (width × height) — the pixel-flood / decompression-bomb cap (P-11). */
  maxPixels?: number;
  /** Max width:height (or height:width) ratio — rejects degenerate strip images. */
  maxRatio?: number;
}

export interface ValidateResult {
  ok: boolean;
  detectedType: string | null;
  detectedMime: string | null;
  sizeBytes: number;
  width?: number;
  height?: number;
  reasons: string[];
}

/** Defaults applied when an option is omitted. Conservative, defense-in-depth. */
const DEFAULTS = {
  maxBytes: 25 * 1024 * 1024, // 25 MiB
  maxPixels: 50_000_000, // 50 MP — well under the 50k×50k pixel-flood (P-11)
  maxRatio: 50, // strips beyond 50:1 are almost always hostile/decode-abusive
};

/**
 * Run the full validation pipeline over a file's bytes. Returns ok:false WITH reasons rather than
 * throwing, so callers can render the rejection (the CLI maps ok:false → non-zero exit).
 */
export async function validateBytes(bytes: Buffer, opts: ValidateOptions = {}): Promise<ValidateResult> {
  const reasons: string[] = [];
  const allow = (opts.allow && opts.allow.length > 0 ? opts.allow : DEFAULT_ALLOW).map((t) =>
    t.trim().toLowerCase().replace(/^\./, ""),
  );
  const maxBytes = opts.maxBytes ?? DEFAULTS.maxBytes;
  const maxPixels = opts.maxPixels ?? DEFAULTS.maxPixels;
  const maxRatio = opts.maxRatio ?? DEFAULTS.maxRatio;

  // A NaN cap (a flag that did not parse) compares false with everything, which would switch the cap off.
  for (const [name, cap] of Object.entries({ maxBytes, maxPixels, maxRatio })) {
    if (Number.isNaN(cap)) reasons.push(`${name} is not a number, so this cap cannot be checked`);
  }

  const sizeBytes = bytes.length;

  // (1) Size cap — first line of defense (O-13).
  if (sizeBytes > maxBytes) {
    reasons.push(`size ${sizeBytes} exceeds max ${maxBytes} bytes`);
  }

  // (2) SVG / HTML refusal — these are XML/HTML DOCUMENTS, not images. file-type does NOT sniff text
  //     formats, so we MUST detect them by content (P-07's spoof = an .html renamed .png; P-09 = SVG).
  //     An XML file is read whole: its <svg> can sit past the first 2 KB, or be in UTF-16 (a zero byte per letter).
  const ft = await fileTypeFromBuffer(bytes).catch(() => undefined); // it throws on a cut-off file: that is no known type
  const whole = ft?.ext === "xml" && sizeBytes <= maxBytes;
  const head = whole ? bytes.toString("latin1").replaceAll("\0", "") : bytes.subarray(0, 2048).toString("utf8");
  if (looksLikeSvg(head)) {
    reasons.push("SVG from untrusted input is refused (XML document → stored XSS + SSRF; O-10/P-09). Rasterize-and-discard in a sandbox if you must accept it.");
    return done(false, null, null, sizeBytes, reasons);
  }
  if (whole && looksLikeActiveXml(head)) {
    reasons.push("XML that a browser can run a script from is refused: it declares an entity or a stylesheet, or it holds SVG or XHTML elements (stored XSS; O-10/P-09).");
    return done(false, null, null, sizeBytes, reasons);
  }
  if (looksLikeHtml(head)) {
    reasons.push("file is HTML, not an allowed image type (the classic .html-renamed-.png stored-XSS spoof; O-02/P-07). Validate by magic bytes, never the client extension.");
    return done(false, null, null, sizeBytes, reasons);
  }

  // (3) Magic-byte type detection — the source of truth, NOT the client extension (O-02 / P-07).
  const detectedType = ft?.ext ?? null;
  const detectedMime = ft?.mime ?? null;

  if (!detectedType) {
    reasons.push("could not determine file type by magic bytes (not a recognized binary format). Refusing — type by structure, never by the client's claim (O-02).");
    return done(false, detectedType, detectedMime, sizeBytes, reasons);
  }

  const normalized = detectedType === "jpg" ? "jpeg" : detectedType;
  const allowNormalized = allow.map((a) => (a === "jpg" ? "jpeg" : a));
  if (!allowNormalized.includes(normalized)) {
    reasons.push(`detected type '${detectedType}' (${detectedMime ?? "?"}) is not in the allowlist [${allow.join(", ")}]`);
  }

  // (4) Pixel-dimension / ratio caps — the pixel-flood / decode-bomb gate (P-11 / S15).
  const dims = readDimensions(bytes, detectedType);
  if (dims) {
    const { width, height } = dims;
    const pixels = width * height;
    if (pixels > maxPixels) {
      reasons.push(`image is ${width}×${height} = ${pixels.toLocaleString()} px, exceeding the ${maxPixels.toLocaleString()} px cap (pixel-flood DoS; P-11)`);
    }
    const ratio = Math.max(width / Math.max(height, 1), height / Math.max(width, 1));
    if (ratio > maxRatio) {
      reasons.push(`aspect ratio ${ratio.toFixed(1)}:1 exceeds the ${maxRatio}:1 cap`);
    }
    return done(reasons.length === 0, detectedType, detectedMime, sizeBytes, reasons, width, height);
  }

  // An image whose size cannot be read must not skip the caps in silence. A type that readDimensions does not read
  // (tiff, ico) is refused only when the caller named a cap.
  const capNamed = opts.maxPixels !== undefined || opts.maxRatio !== undefined;
  if (SIZED_TYPES.includes(detectedType) || (capNamed && detectedMime?.startsWith("image/"))) {
    reasons.push(`could not read the pixel size of this ${detectedType}, so the pixel and ratio caps cannot be checked`);
  }

  return done(reasons.length === 0, detectedType, detectedMime, sizeBytes, reasons);
}

function done(
  ok: boolean,
  detectedType: string | null,
  detectedMime: string | null,
  sizeBytes: number,
  reasons: string[],
  width?: number,
  height?: number,
): ValidateResult {
  const result: ValidateResult = { ok, detectedType, detectedMime, sizeBytes, reasons };
  if (width !== undefined) result.width = width;
  if (height !== undefined) result.height = height;
  return result;
}

function looksLikeSvg(head: string): boolean {
  // The tag may carry a namespace prefix (<s:svg>). [^<>] keeps the second pattern fast on a long file.
  return /<\s*(?:[^\s<>:/!?]+:)?svg[\s/>]/i.test(head) || /<\?xml[^<>]*>\s*<!doctype\s+svg/i.test(head);
}

/** An entity can hold a tag that no pattern sees, a stylesheet can write one, and any prefix can stand for SVG or XHTML. */
function looksLikeActiveXml(xml: string): boolean {
  if (/<!ENTITY|<\?xml-stylesheet/i.test(xml)) return true;
  // A browser reads "&#x68;" as "h", in a namespace too.
  const read = xml.replace(/&#(?:x([0-9a-f]+)|([0-9]+));/gi, (_, hex?: string, dec?: string) => {
    const code = hex ? Number.parseInt(hex, 16) : Number(dec);
    return code < 128 ? String.fromCharCode(code) : " ";
  });
  return /www\.w3\.org\/(?:1999\/xhtml|2000\/svg)/i.test(read);
}

function looksLikeHtml(head: string): boolean {
  return /<!doctype\s+html/i.test(head) || /<\s*html[\s>]/i.test(head) || /<\s*script[\s>]/i.test(head);
}

/** The types readDimensions reads. */
const SIZED_TYPES = ["png", "apng", "gif", "jpg", "webp", "avif"];

/**
 * Read image dimensions from header bytes for the common raster formats — no native `sharp` dependency
 * (keeps the CI gate $0 and portable). Returns null for formats we don't header-parse (the type/size
 * caps still apply).
 */
export function readDimensions(buf: Buffer, type: string): { width: number; height: number } | null {
  try {
    if (type === "png" || type === "apng") return readPngDimensions(buf);
    if (type === "gif") return readGifDimensions(buf);
    if (type === "jpg" || type === "jpeg") {
      return readJpegDimensions(buf);
    }
    if (type === "webp") return readWebpDimensions(buf);
    if (type === "avif" || type === "heic") return readAvifDimensions(buf); // the same boxes hold the size
    if (type === "bmp") return readBmpDimensions(buf);
    return null;
  } catch {
    return null;
  }
}

/** PNG: the IHDR chunk holds the size. It belongs first and alone, but some decoders open a later one, so take the largest. */
function readPngDimensions(buf: Buffer): { width: number; height: number } | null {
  let width = 0;
  let height = 0;
  for (let at = 8; at + 16 <= buf.length; at += 12 + buf.readUInt32BE(at)) {
    const type = buf.toString("latin1", at + 4, at + 8);
    if (type === "IDAT") break; // the pixels start here
    if (type === "IHDR") {
      width = Math.max(width, buf.readUInt32BE(at + 8));
      height = Math.max(height, buf.readUInt32BE(at + 12));
    }
  }
  return width && height ? { width, height } : null;
}

/** GIF: the screen size is at offset 6, but a frame may reach past the screen, and decoders open the whole frame. */
function readGifDimensions(buf: Buffer): { width: number; height: number } {
  let width = buf.readUInt16LE(6);
  let height = buf.readUInt16LE(8);
  const colorTable = (flags: number): number => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let at = 13 + colorTable(buf.readUInt8(10));
  while (at < buf.length && buf[at] !== 0x3b) {
    if (buf[at] === 0x2c) {
      width = Math.max(width, buf.readUInt16LE(at + 1) + buf.readUInt16LE(at + 5));
      height = Math.max(height, buf.readUInt16LE(at + 3) + buf.readUInt16LE(at + 7));
      at += 11 + colorTable(buf.readUInt8(at + 9));
    } else if (buf[at] === 0x21) {
      at += 2;
    } else {
      at += 1; // a stray byte between blocks: decoders skip it
      continue;
    }
    while (buf[at]) at += 1 + buf.readUInt8(at); // data blocks, up to an empty one
    at += 1;
  }
  return { width, height };
}

/** WebP: the first chunk (at offset 12) is VP8X, VP8L or VP8, and each one stores the size its own way. */
function readWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  const chunk = buf.toString("latin1", 12, 16);
  if (chunk === "VP8X") {
    return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
  }
  if (chunk === "VP8L") {
    const bits = buf.readUInt32LE(21); // two 14-bit fields, each stored minus one
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8 ") {
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  }
  return null;
}

/** BMP: the header length at offset 14 tells the old layout (12) from all later ones. A height below zero means top to bottom. */
function readBmpDimensions(buf: Buffer): { width: number; height: number } | null {
  const old = buf.readUInt32LE(14) === 12;
  const width = old ? buf.readUInt16LE(18) : Math.abs(buf.readInt32LE(18));
  const height = old ? buf.readUInt16LE(20) : Math.abs(buf.readInt32LE(22));
  return width && height ? { width, height } : null;
}

/** AVIF and HEIC: sizes are in the ispe boxes under meta/iprp/ipco. Tiles and thumbnails have their own, so take the largest. */
function readAvifDimensions(buf: Buffer): { width: number; height: number } | null {
  const sizes: { width: number; height: number }[] = [];
  const walk = (start: number, end: number): void => {
    let at = start;
    while (at + 8 <= end) {
      const declared = buf.readUInt32BE(at);
      const type = buf.toString("latin1", at + 4, at + 8);
      const headerLen = declared === 1 ? 16 : 8; // 1 means a 64-bit size follows; 0 means "to the end"
      const size = declared === 1 ? Number(buf.readBigUInt64BE(at + 8)) : declared === 0 ? end - at : declared;
      if (size < headerLen) return;
      const body = at + headerLen;
      const next = Math.min(at + size, end);
      if (type === "meta") walk(body + 4, next); // skip its version and flags
      else if (type === "iprp" || type === "ipco") walk(body, next);
      else if (type === "ispe") sizes.push({ width: buf.readUInt32BE(body + 4), height: buf.readUInt32BE(body + 8) });
      at = next;
    }
  };
  walk(0, buf.length);
  return sizes.sort((a, b) => b.width * b.height - a.width * a.height)[0] ?? null;
}

/** Scan JPEG segments for the SOF markers, which carry height/width. There should be one; if there are more, take the largest. */
function readJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  let width = 0;
  let height = 0;
  let offset = 2; // skip SOI (0xFFD8)
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    // Any marker may be preceded by 0xFF fill bytes. Decoders skip them, so we must too.
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xd9) break; // the end of the picture: phones put a second one after it
    // A stuffed 00, TEM (01) and RST0..RST7 (D0..D7) have no length field to jump over.
    if (marker === 0x00 || marker === 0x01 || (marker !== undefined && marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    // SOF0..SOF15 (excluding DHT/JPG/DAC at C4/C8/CC) carry frame dimensions.
    if (marker !== undefined && marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      height = Math.max(height, buf.readUInt16BE(offset + 5));
      width = Math.max(width, buf.readUInt16BE(offset + 7));
    }
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2) break;
    offset += 2 + segLen;
  }
  return width && height ? { width, height } : null;
}
