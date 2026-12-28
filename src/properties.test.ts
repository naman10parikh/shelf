// properties.test.ts: rules for any input, on seeded random inputs. A broken rule prints its input. The 30 s limits are for a busy machine.

import { beforeEach, expect, it, vi } from "vitest";
import { Command, type Option } from "commander";
import { S3Client } from "@aws-sdk/client-s3";
import { registerBrain } from "./commands/brain.js";
import { registerCost } from "./commands/cost.js";
import { registerEval } from "./commands/eval.js";
import { registerGet } from "./commands/get.js";
import { registerLifecycle } from "./commands/lifecycle.js";
import { registerMigrate } from "./commands/migrate.js";
import { registerPresign } from "./commands/presign.js";
import { registerUpload } from "./commands/upload.js";
import { registerValidate } from "./commands/validate.js";
import { setJsonMode } from "./lib/output.js";
import { presignGet, presignPost, presignPut } from "./lib/presigner.js";
import { validateBytes } from "./lib/validate.js";

let seed = 0;
beforeEach(() => void (seed = 20261227));
const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647; // Park-Miller: seeded, so a failure repeats
const int = (min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
const pick = <T>(list: readonly T[]): T => list[int(0, list.length - 1)] as T;
const all = (...parts: Buffer[]): Buffer => Buffer.concat(parts);
const raw = (s: string): Buffer => Buffer.from(s, "latin1");
const be = (n: number, bytes = 4): Buffer => Buffer.from(n.toString(16).padStart(bytes * 2, "0"), "hex");
const le = (n: number, bytes = 2): Buffer => be(n, bytes).reverse();
const junk = (): Buffer => Buffer.from(Array.from({ length: int(0, 40) }, () => int(0, 255)));
const chunk = (type: string, data: Buffer): Buffer => all(be(data.length), raw(type), data, be(0));
const ihdr = (w: number, h: number): Buffer => chunk("IHDR", all(be(w), be(h), raw("\x08\x06\0\0\0")));
const frame = (w: number, h: number): Buffer => all(raw(",\0\0\0\0"), le(w), le(h), raw("\0\x02\x01D\0"));
const segment = (marker: number, data: Buffer): Buffer => all(be(0xff00 + marker, 2), be(data.length + 2, 2), data);
const padding = (): Buffer => pick([raw(""), raw("\xff"), raw("\xff\x01"), segment(pick([0xe1, 0xfe, 0xdb]), junk())]);
const sof = (w: number, h: number): Buffer => segment(pick([0xc0, 0xc2]), all(be(8, 1), be(h, 2), be(w, 2), junk()));
const webp = (type: string, body: Buffer): Buffer => all(raw("RIFF"), le(body.length + 12, 4), raw(`WEBP${type}`), le(body.length, 4), body);
const box = (type: string, ...parts: Buffer[]): Buffer => all(be(all(...parts).length + 8), raw(type), ...parts);
const ispe = (w: number, h: number): Buffer => box("ispe", be(0), be(w), be(h));

/** Files that open at w x h. `small` is a 1 x 1 size written before the real one, as an attacker would. */
const PICTURES: Record<string, (w: number, h: number, small: boolean) => Buffer> = {
  png: (w, h, small) => all(raw("\x89PNG\r\n\x1a\n"), small ? ihdr(1, 1) : raw(""), ihdr(w, h), chunk(pick(["tEXt", "acTL"]), junk()), chunk("IDAT", junk())),
  gif: (w, h, small) => all(raw("GIF89a"), le(small ? 1 : w), le(small ? 1 : h), raw("\0\0\0!\xfe\x02hi\0"), frame(1, 1), frame(w, h), raw(";")),
  jpg: (w, h, small) => all(raw("\xff\xd8"), segment(0xe0, raw("JFIF\0")), padding(), small ? sof(1, 1) : padding(), sof(w, h), segment(0xda, junk())),
  brokenJpg: (w, h) => all(raw("\xff\xd8\xff\xe5\0\0"), sof(w, h), segment(0xda, junk())), // decoders skip the empty segment
  vp8x: (w, h) => webp("VP8X", all(be(0), le(w - 1, 3), le(h - 1, 3))),
  vp8l: (w, h) => webp("VP8L", all(raw("/"), le(w - 1 + (h - 1) * 16384, 4))),
  vp8: (w, h) => webp("VP8 ", all(raw("\0\0\0\x9d\x01*"), le(w), le(h))),
  avif: (w, h, small) => all(box("ftyp", raw("avif\0\0\0\0avifmif1")), box("meta", be(0), box("iprp", box("ipco", small ? ispe(1, 1) : raw(""), ispe(w, h))))),
  heic: (w, h, small) => all(box("ftyp", raw("heic\0\0\0\0mif1heic")), box("meta", be(0), box("iprp", box("ipco", small ? ispe(1, 1) : raw(""), ispe(w, h))))),
  bmp: (w, h) => all(raw("BM"), be(0, 8), le(54, 4), le(40, 4), le(w, 4), pick([le(h, 4), le(2 ** 32 - h, 4)]), le(1), le(24), junk()), // a height below zero means top to bottom
  oldBmp: (w, h) => all(raw("BM"), be(0, 8), le(26, 4), le(12, 4), le(w), le(h), le(1), le(24), junk()),
};
/** With no cap named, one of these is accepted when its size cannot be read, so it is not cut short here. */
const UNSIZED = ["heic", "bmp", "oldBmp"];

it("a picture is accepted only at the size it opens at, and only inside every cap", async () => {
  for (let i = 0; i < 1500; i++) {
    const [kind, make] = pick(Object.entries(PICTURES));
    const [w, h, small] = [pick([1, int(1, 300), int(1, 16383)]), pick([1, int(1, 300), int(1, 16383)]), random() < 0.5];
    const [full, cut] = [make(w, h, small), !small && !UNSIZED.includes(kind) && random() < 0.3];
    const bytes = cut ? full.subarray(0, int(0, full.length)) : full;
    const maxBytes = pick([undefined, undefined, undefined, full.length, full.length - 1, 0, NaN]);
    const maxPixels = pick([undefined, undefined, undefined, w * h, w * h - 1, 1e6, NaN]);
    const maxRatio = pick([undefined, undefined, undefined, 50, 1.78, NaN]);
    const r = await validateBytes(bytes, { maxBytes, maxPixels, maxRatio, allow: ["png", "apng", "gif", "jpg", "webp", "avif", "heic", "bmp"] }).catch((e: Error) => ({ ok: true, width: 0, height: 0, reasons: [`threw ${e.message}`] }));
    const inside = bytes.length <= (maxBytes ?? 25 * 2 ** 20) && w * h <= (maxPixels ?? 5e7) && Math.max(w / h, h / w) <= (maxRatio ?? 50);
    const input = `${kind} ${w}x${h}, caps ${maxBytes} bytes ${maxPixels} px ${maxRatio}:1, hex ${bytes.toString("hex")}: ${r.reasons}`;
    if (r.ok) expect([inside, r.width, r.height], input).toEqual([true, w, h]);
    else if (!cut && kind !== "brokenJpg") expect(inside, input).toBe(false);
  }
}, 30_000);

it("an SVG document is refused, whatever types are allowed", async () => {
  const bom = String.fromCharCode(0xfeff);
  for (let i = 0; i < 1000; i++) {
    const before = pick(["", "\n", "<?a b?>", "<!DOCTYPE svg>", `<!--${pick(["x".repeat(int(0, 4000)), "写真 🙂 ".repeat(int(0, 400))])}-->`]);
    const doc = `${pick(["", '<?xml version="1.0"?>'])}${before}<${pick(["", "s:", "a-b.c:"])}svg${pick([" onload='alert(1)'>", "\n>", "/>", ">"])}`;
    const bytes = pick([Buffer.from(doc), Buffer.from(bom + doc), Buffer.from(bom + doc, "utf16le"), Buffer.from(bom + doc, "utf16le").swap16()]);
    const allow = pick([undefined, ["xml"], ["svg", "xml"], ["png", " XML"]]);
    expect((await validateBytes(bytes, { allow })).ok, `allow ${allow}: ${bytes.toString("latin1")}`).toBe(false);
  }
}, 30_000);

it("an XML file that a browser could run a script from is refused, and a plain one is not", async () => {
  const XHTML = "http://www.w3.org/1999/xhtml";
  /** The same text with some letters written as character references, which a browser reads as the letters. */
  const hidden = (s: string): string => [...s].map((c) => (random() < 0.2 ? pick([`&#${c.charCodeAt(0)};`, `&#x${c.charCodeAt(0).toString(16)};`]) : c)).join("");
  const name = (): string => pick(["a", "h", "x-1", "é", "写真"]);
  const DOCS: (() => [string, boolean])[] = [
    () => [`<!DOCTYPE a [<!ENTITY e "${pick(["&#60;", "&#x3c;", "<"])}svg onload='alert(1)'/>">]><a>&e;</a>`, false],
    () => [`<?xml-stylesheet type="text/xsl" href="${pick(["#s", "https://x.example/s.xsl"])}"?><a/>`, false],
    () => { const p = name(); return [`<a xmlns:${p}="${hidden(XHTML)}"><${p}:${pick(["script>alert(1)</", "img src='x' onerror='alert(1)'></"])}${p}:script></a>`, false]; },
    () => { const p = name(); return [`<${p}:svg xmlns:${p}="http://www.w3.org/2000/svg"/>`, false]; },
    () => [`<${name()}><title>${pick(["Q3 &amp; Q4", "a svg file", "script", "entity", "写真 🙂", "&#233;"])}</title></a>`, true],
  ];
  for (let i = 0; i < 1000; i++) {
    const [body, plain] = pick(DOCS)();
    const doc = `<?xml version="1.0"?>${pick(["", "\n", `<!--${"x".repeat(int(0, 4000))}-->`])}${body}`;
    const bytes = pick([Buffer.from(doc), Buffer.from(String.fromCharCode(0xfeff) + doc, "utf16le")]);
    expect((await validateBytes(bytes, { allow: ["xml"] })).ok, doc).toBe(plain);
  }
}, 30_000);

it("a migration plan names exactly the two places asked for and never deletes, or it is refused", async () => {
  const words = (step: string): string[] => (step.match(/(?:'[^']*'|\\.|[^\s'\\])+/g) ?? []).map((w) => w.replace(/'([^']*)'|\\(.)/g, "$1$2"));
  const places = ["my-bucket", "b/2026/a b", "b/it's", "b/$HOME", "b/x;y", "b/写真", "b/#1", "", "/", " "];
  for (let i = 0; i < 1000; i++) {
    const place = (): string => pick(["s3", "r2", "b2", "S3", ""]) + pick([":", ":", ":", ":", ""]) + pick(places);
    const from = place();
    const to = random() < 0.1 ? from + pick(["", "/"]) : place();
    const named = (p: string): boolean => /^\w+:/.test(p) && p.replace(/^\w+:/, "").replace(/[/ ]/g, "") !== "";
    const program = new Command().exitOverride();
    registerMigrate(program);
    let out = "";
    const write = vi.spyOn(process.stdout, "write").mockImplementation((s) => ((out += String(s)), true));
    setJsonMode(true);
    const ran = await program.parseAsync(["node", "shelf", "migrate", "plan", "--from", from, "--to", to]).then(() => true, () => false);
    setJsonMode(false);
    write.mockRestore();
    const input = JSON.stringify({ from, to });
    expect(ran, input).toBe(named(from) && named(to) && from.replace(/\/$/, "") !== to.replace(/\/$/, ""));
    if (!ran) continue;
    const steps = (JSON.parse(out) as { rcloneSteps: string[] }).rcloneSteps;
    expect(steps.filter((s) => !s.startsWith("#")).join("\n"), input).not.toMatch(/rclone (sync|move|delete|purge|dedupe)|--delete/);
    expect(words(steps[0] ?? "").slice(0, 4), input).toEqual(["rclone", "copy", from, to]);
  }
}, 30_000);

it("a signed form or link is for exactly the key, size, type and time asked for, or it is refused", async () => {
  const client = new S3Client({ region: "us-east-1", endpoint: "http://localhost:9000", forcePathStyle: true, credentials: { accessKeyId: "x", secretAccessKey: "x" } });
  const steps = ["a", "photo.png", "v1..2.pdf", "Письмо", "写真 🙂", "+", "%2e%2e", "x?y#z&k=v", "'\"\\", "$key", "a".repeat(900), ".", "..", "", "${filename}", "a\nb", "\0"];
  for (let i = 0; i < 1000; i++) {
    const key = Array.from({ length: int(0, 4) }, () => pick(steps)).join(pick(["/", ""]));
    const [ttlSeconds, maxBytes, type] = [pick([1, 900, int(1, 604800), 604801, 2592000]), int(1, 5e9), pick(["", "image/", "image/png"])];
    const linkable = key !== "" && !key.split("/").some((s) => s === "." || s === "..") && ttlSeconds <= 604800;
    const storable = linkable && !key.includes("..") && !key.startsWith("/") && !key.includes("${filename}") && !/[\n\0]/.test(key);
    const sign = pick([presignGet, presignPut, presignPost]);
    const signed = await sign({ target: { backend: "minio", region: "us-east-1", client }, bucket: "demo", key, ttlSeconds, maxBytes, contentTypePrefix: type }).catch(() => null);
    const input = JSON.stringify({ key, ttlSeconds, maxBytes, type, sign: sign.name });
    expect(signed !== null, input).toBe(sign === presignGet ? linkable : storable);
    if (signed?.method === "POST") {
      const { expiration, conditions } = JSON.parse(Buffer.from(signed.fields.Policy ?? "", "base64").toString()) as { expiration: string; conditions: unknown[] };
      const about = (word: string): unknown[] => conditions.filter((c) => (Array.isArray(c) ? c.includes(word) || c.includes(`$${word}`) : word in (c as object)));
      expect([about("key"), about("bucket"), about("content-length-range")], input).toEqual([[{ key }], [{ bucket: "demo" }], [["content-length-range", 0, maxBytes]]]);
      const types = about("Content-Type").map((c) => Object.values(c as object).at(-1) as unknown);
      expect([signed.fields.key, ...new Set(types)], input).toEqual(type ? [key, type] : [key]);
      expect(Math.abs(Date.parse(expiration) - Date.now() - ttlSeconds * 1000), input).toBeLessThan(5000);
    } else if (signed) {
      const url = new URL(signed.url);
      expect([decodeURIComponent(url.pathname), url.searchParams.get("X-Amz-Expires")], input).toEqual([`/demo/${key}`, String(ttlSeconds)]);
    }
  }
}, 30_000);

it("a number typed after a flag is used exactly as typed, or refused", () => {
  const program = new Command();
  for (const add of [registerBrain, registerCost, registerEval, registerGet, registerLifecycle, registerMigrate, registerPresign, registerUpload, registerValidate]) add(program);
  const flags = (c: Command): Option[] => [...c.options, ...c.commands.flatMap(flags)];
  const read = (flag: Option, typed: string): unknown => flag.parseArg?.(typed, undefined);
  const numeric = flags(program).filter((flag) => flag.parseArg && read(flag, "2") === 2);
  expect(numeric.length).toBe(14);
  for (let i = 0; i < 1500; i++) {
    const flag = pick(numeric);
    const n = pick([int(1, 3), int(0, 1e9), -int(1, 99), random() * 100]);
    const typed = pick([`${n}`, `${n}`, `${n}`, n + pick(["MB", "m", "w", " days", ",000", ",5", ":9", "/2", "%", "_000", "🙂"]), "", " ", "NaN", "many", "７", "9".repeat(400)]);
    let used: unknown;
    try { used = read(flag, typed); } catch { continue; } // Intentionally silent: a refusal is a right answer
    expect([String(used), Number(used) > 0 || flag.long?.endsWith("-gb")], `${flag.long} "${typed}" was read as ${used}`).toEqual([typed, true]);
  }
}, 30_000);
