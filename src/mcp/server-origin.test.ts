// server-origin.test.ts: a web page must not be able to call the local MCP server (DNS rebinding). Listens on a
// free local port; no backend needed. Uses node:http so the Origin and Host headers are sent exactly as written.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { buildHttpServer } from "./server.js";

const http = buildHttpServer();

beforeAll(async () => {
  await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
});

afterAll(() => {
  http.close();
  http.closeAllConnections();
});

/** POST tools/list with the given extra headers. */
function listTools(headers: Record<string, string>): Promise<{ status: number; body: string }> {
  const { port } = http.address() as AddressInfo;
  return new Promise((done, reject) => {
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path: "/mcp",
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (body += chunk));
        res.on("end", () => done({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
  });
}

describe("MCP over HTTP refuses web pages from other sites", () => {
  it("answers 403 to a rebound page and to an opaque origin", async () => {
    for (const origin of ["http://evil.example:8790", "null"]) {
      const res = await listTools({ origin, host: "evil.example:8790" });
      expect(res.status, `origin ${origin} was answered\n${res.body}`).toBe(403);
      expect(res.body).not.toContain("presign_get");
    }
  });

  it("still answers an agent with no Origin and a page on this machine", async () => {
    for (const headers of [{}, { origin: "http://localhost:3000" }]) {
      const res = await listTools(headers);
      expect(res.status, res.body).toBe(200);
      expect(res.body).toContain("presign_get");
    }
  });
});
