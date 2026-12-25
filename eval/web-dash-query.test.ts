// web-dash-query.test.ts — a cockpit query may contain words that start with a dash (needs `pnpm build`).

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), "..", "web", "server.mjs");
let child: ChildProcess;
let base = "";

function freePort(): Promise<number> {
  return new Promise((done) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => done(port));
    });
  });
}

beforeAll(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [SERVER], { env: { ...process.env, SHELF_WEB_PORT: String(port) } });
  await new Promise<void>((done, fail) => {
    child.stdout?.once("data", () => done());
    child.once("exit", () => fail(new Error("cockpit server exited before it was ready")));
  });
});

afterAll(() => {
  child.kill("SIGKILL");
});

describe("cockpit — words that start with a dash", () => {
  const q = "aws s3 sync --delete";

  it("brain search keeps the word in the query", async () => {
    const res = await fetch(`${base}/api/brain?q=${encodeURIComponent(q)}`);
    const body = (await res.json()) as { query?: string; results?: unknown[] };
    expect(res.status).toBe(200);
    expect(body.query).toBe(q);
    expect(body.results?.length).toBeGreaterThan(0);
  }, 30_000);

  it("ask keeps the word in the question", async () => {
    const res = await fetch(`${base}/api/explain-text?q=${encodeURIComponent(q)}`);
    const body = (await res.json()) as { query?: string };
    expect(res.status).toBe(200);
    expect(body.query).toBe(q);
  }, 30_000);

  it("a CLI failure is still a 502, never a 200", async () => {
    const res = await fetch(`${base}/api/explain-text?q=-h`);
    expect(res.status).toBe(502);
  }, 30_000);
});
