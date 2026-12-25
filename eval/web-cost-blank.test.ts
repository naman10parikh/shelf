// web-cost-blank.test.ts — the cockpit cost endpoint refuses a blank or missing number.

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

describe("cockpit — /api/cost input check", () => {
  for (const qs of ["egressGb=&storageGb=500", "egressGb=1000&storageGb=", "storageGb=500"]) {
    it(`refuses ${qs}`, async () => {
      const res = await fetch(`${base}/api/cost?${qs}`);
      expect(res.status).toBe(400);
    }, 30_000);
  }

  it("still accepts a typed 0", async () => {
    const res = await fetch(`${base}/api/cost?egressGb=0&storageGb=500`);
    expect(res.status).not.toBe(400);
  }, 30_000);
});
