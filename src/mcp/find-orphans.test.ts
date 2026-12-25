// find-orphans.test.ts — a bucket with a very long orphan listing must still be reported. A stand-in rclone on PATH
// prints 2 MB, more than spawnSync's 1 MiB default. No real rclone, no network.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "./server.js";

const dir = mkdtempSync(join(tmpdir(), "shelf-rclone-"));
const oldPath = process.env.PATH;
const server = buildServer();
const client = new Client({ name: "test", version: "0.0.0" });

beforeAll(async () => {
  writeFileSync(join(dir, "rclone"), "#!/bin/sh\nhead -c 2000000 /dev/zero | tr '\\0' x\n", { mode: 0o755 });
  process.env.PATH = `${dir}${delimiter}${oldPath ?? ""}`;
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
});

afterAll(async () => {
  process.env.PATH = oldPath;
  await client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("find_orphans", () => {
  it("returns a listing longer than 1 MiB instead of 'rclone unavailable'", async () => {
    const res = await client.callTool({ name: "find_orphans", arguments: { bucket: "demo", remote: "r2" } });
    const payload = res.structuredContent as { ok: boolean; reason?: string; raw?: string };
    expect(payload.reason).toBeUndefined();
    expect(payload.ok).toBe(true);
    expect(payload.raw?.length).toBe(2_000_000);
  });
});
