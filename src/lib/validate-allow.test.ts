// validate-allow.test.ts: a list written "jpg, png" must allow a PNG, and must still refuse what it does not name.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { validateBytes } from "./validate.js";

const png = readFileSync("eval/fixtures/hello.png");

describe("the allowlist", () => {
  it("ignores spaces around a type", async () => {
    const result = await validateBytes(png, { allow: "jpg, png".split(",") });
    expect(result.reasons).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("still refuses a type that is not listed", async () => {
    expect((await validateBytes(png, { allow: "jpg, gif".split(",") })).ok).toBe(false);
  });

  it("refuses an SVG when XML is listed, wherever its tag is, and still takes a plain XML file", async () => {
    const xml = (body: string): Buffer => Buffer.from(`<?xml version="1.0"?>${body}`);
    const allow = ["xml"];
    expect((await validateBytes(xml(`<!--${"x".repeat(3000)}--><svg onload="alert(1)"/>`), { allow })).ok).toBe(false);
    expect((await validateBytes(xml('<s:svg xmlns:s="http://www.w3.org/2000/svg" onload="alert(1)"/>'), { allow })).ok).toBe(false);
    expect((await validateBytes(xml("<rss><channel/></rss>"), { allow })).ok).toBe(true);
  });
});
