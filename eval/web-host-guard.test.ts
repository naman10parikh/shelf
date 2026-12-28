// web-host-guard.test.ts — a web page must not be able to read the local cockpit (DNS rebinding).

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

/** node:http sends the Host header as written; fetch would not let us set it. */
function getAs(
  host: string,
  path: string,
  headers: Record<string, string> = {},
  method = "GET",
): Promise<{ status: number; body: string }> {
  return new Promise((done, fail) => {
    const req = request({ host: "127.0.0.1", port, method, path, agent: false, headers: { host, ...headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (body += chunk));
      res.on("end", () => done({ status: res.statusCode ?? 0, body }));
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

describe("cockpit — requests for another host name", () => {
  it("refuses a rebound page and sends no run log", async () => {
    const res = await getAs(`evil.example:${port}`, "/api/runs");
    expect(res.status).toBe(403);
    expect(res.body).not.toContain('"runs"');
  });

  it("still answers this machine by either name", async () => {
    for (const name of ["127.0.0.1", "localhost"]) {
      expect((await getAs(`${name}:${port}`, "/api/runs")).status).toBe(200);
    }
  });

  it("refuses what a page of another site sends, and still opens from a link there", async () => {
    const host = `localhost:${port}`;
    const foreign: Record<string, string>[] = [
      { origin: "https://evil.example" },
      { origin: "null" },
      { origin: "http://localhost:3000" }, // a page on another port of this machine
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "same-site" },
    ];
    for (const headers of foreign) {
      expect((await getAs(host, "/api/runs", headers)).status, JSON.stringify(headers)).toBe(403);
      expect((await getAs(host, "/", headers, "POST")).status, JSON.stringify(headers)).toBe(403);
      expect((await getAs(host, "/", headers)).status, JSON.stringify(headers)).toBe(200);
    }
    const own = { origin: `http://${host}`, "sec-fetch-site": "same-origin" };
    expect((await getAs(host, "/api/runs", own)).status).toBe(200);
    expect((await getAs(host, "/api/runs", own, "POST")).status).toBe(405);
  });
});
