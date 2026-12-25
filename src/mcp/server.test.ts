// server.test.ts — HTTP mode must answer every request, not only the first. The SDK throws when a stateless
// transport is reused, so each request needs its own. Listens on a free local port; no backend needed.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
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

describe("MCP over Streamable-HTTP", () => {
  it("answers more than one request", async () => {
    const { port } = http.address() as AddressInfo;
    for (const id of [1, 2, 3]) {
      const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/list" }),
      });
      const body = await res.text();
      expect(res.status, `request ${id} failed\n${body}`).toBe(200);
      expect(body).toContain("set_lifecycle");
    }
  });
});
