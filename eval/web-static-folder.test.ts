// web-static-folder.test.ts — a static path that resolves to a folder is a 404, never a crash.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { request } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = resolve(dirname(fileURLToPath(import.meta.url)), "..", "web", "server.mjs");
let child: ChildProcess;
let port = 0;

function freePort(): Promise<number> {
  return new Promise((done) => {
    const s = createServer();
    s.listen(0, "127.0.0.1", () => {
      const { port: p } = s.address() as AddressInfo;
      s.close(() => done(p));
    });
  });
}

/** node:http sends the path as written; fetch would tidy it first. */
function rawGet(path: string): Promise<number> {
  return new Promise((done, fail) => {
    const req = request({ host: "127.0.0.1", port, path, agent: false }, (res) => {
      res.resume();
      res.on("end", () => done(res.statusCode ?? 0));
    });
    req.on("error", fail);
    req.end();
  });
}

beforeAll(async () => {
  port = await freePort();
  child = spawn(process.execPath, [SERVER], { env: { ...process.env, SHELF_WEB_PORT: String(port) } });
  await new Promise<void>((done, fail) => {
    child.stdout?.once("data", () => done());
    child.once("exit", () => fail(new Error("cockpit server exited before it was ready")));
  });
});

afterAll(() => {
  child.kill("SIGKILL");
});

describe("cockpit — static path that is a folder", () => {
  it("answers 404 and keeps running", async () => {
    expect(await rawGet("/.//")).toBe(404);
    expect(await rawGet("/api/health")).toBe(200);
    expect(await rawGet("/")).toBe(200);
  });
});
