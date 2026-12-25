// web-ask-no-match.test.ts — the ask view says so when the brain has no match.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..", "web", "app.js");

/** Run the real ask() against a stub page and a canned server answer; return the rendered HTML. */
async function renderAsk(question: string, answer: unknown): Promise<string> {
  const els: Record<string, { value: string; innerHTML: string }> = {
    "#ask-q": { value: question, innerHTML: "" },
    "#ask-answer": { value: "", innerHTML: "" },
  };
  const ctx = createContext({
    document: { querySelector: (sel: string) => els[sel], querySelectorAll: () => [], addEventListener: () => {} },
    fetch: async () => ({ ok: true, status: 200, json: async () => answer }),
  });
  runInContext(readFileSync(APP, "utf8"), ctx);
  await runInContext("ask()", ctx);
  return els["#ask-answer"]!.innerHTML;
}

describe("cockpit — ask with no match", () => {
  it("says nothing was found instead of showing a top match", async () => {
    const html = await renderAsk("zzqqxx", { query: "zzqqxx", results: [] });
    expect(html).not.toContain("top match");
    expect(html).toContain("No brain entry found");
  });

  it("still renders a real match", async () => {
    const html = await renderAsk("presigned put", {
      query: "presigned put",
      matched: "P-01",
      file: "brain/KNOWN-PITFALLS.md",
      heading: "P-01",
      body: "the body",
      alternatives: [],
    });
    expect(html).toContain("the body");
  });
});
