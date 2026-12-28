// web-escape.test.ts — whatever a note, a run or the CLI says, the cockpit shows it as text: it can add no tag.

import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..", "web", "app.js");

let seed = 20261228;
const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n; // seeded, so a failure repeats
const PIECES = [
  "<img src=x onerror=alert(1)>", "<script>", "</script>", "<svg onload=alert(1)>", '" onclick="alert(1)', "' onclick='alert(1)",
  "</pre>", "<!--", "**", "**<b>**", "&lt;b&gt;", "&#39;", "&", "<", ">", '"', "'", "`", "$1", "\n", " ", "a", "é", "👧", "\0", "\\",
];
const CHARS: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** One reply that fits every endpoint, with the same text in each field the page can show. */
const reply = (t: string, found: boolean): unknown => ({
  error: t,
  files: [t],
  workloads: [t],
  markdown: t,
  results: found ? [{ node: t, heading: t, file: t, score: t }] : [],
  runs: [{ ts: t, command: t, args: t, model: t, traceId: t, toolCount: t, outcome: t }],
  tasks: [{ id: t, scenario: t, title: t, levels: [t], checks: t }],
  rollup: { total: t, ciBlocking: t, byLevel: { L1: t, L2: t, L3: t } },
  ...{ workload: t, backend: t, why: t, flipWhen: t, default: t },
  ...{ r2: { provider: t }, s3: { provider: t }, cheaperForThisWorkload: t, flipNote: t, caveat: t },
  ...{ id: t, file: t, heading: t, body: t, alternatives: [{ node: t, heading: t, score: t }] },
});

it("shows 1,200 generated texts as text in every view", async () => {
  let text = "";
  let kind = 0; // 0 is an error message, 1 a search with no hits, the rest a full reply
  let painted = "";
  const el = {
    get value() {
      return text;
    },
    set innerHTML(html: string) {
      painted += html;
    },
    classList: { add() {}, toggle() {} },
    dataset: {},
    setAttribute() {},
    addEventListener() {},
    appendChild() {},
    scrollIntoView() {},
  };
  const page = createContext({
    document: { querySelector: () => el, querySelectorAll: () => [], createElement: () => el, addEventListener() {} },
    fetch: async () => ({ ok: kind > 0, status: 502, json: async () => reply(text, kind > 1) }),
  });
  runInContext(readFileSync(APP, "utf8"), page);
  const OWN = /<\/?(?:div|span|pre|strong|code|table|thead|tbody|tr|t[hd])(?: class="[\w -]+")?(?: style="[\w:;,.() -]+")?>/g;

  for (let i = 0; i < 1200; i++) {
    text = Array.from({ length: 1 + rnd(10) }, () => PIECES[rnd(PIECES.length)]).join("");
    kind = i % 4;
    painted = "";
    for (const view of ["openArtifact", "readById", "pickBackend"]) await page[view](text);
    for (const view of ["loadArtifactList", "runBrainSearch", "loadRuns", "loadEval", "loadWorkloadChips", "estimateCost", "ask"]) {
      await page[view]();
    }
    expect(painted.replace(OWN, ""), JSON.stringify(text)).not.toMatch(/[<>]/);

    const safe: string = page.esc(text);
    expect(safe).not.toMatch(/[<>"']/);
    expect(safe.replace(/&(?:amp|lt|gt|quot|#39);/g, (c) => CHARS[c]!)).toBe(text);
  }
});
