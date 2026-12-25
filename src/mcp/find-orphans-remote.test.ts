// find-orphans-remote.test.ts — the 'remote' argument must be a configured remote's name, never an inline rclone
// backend or a flag. A stand-in rclone on PATH leaves a marker file when it runs. No real rclone, no network.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "./server.js";

const dir = mkdtempSync(join(tmpdir(), "shelf-rclone-"));
const marker = join(dir, "ran");
const oldPath = process.env.PATH;
const server = buildServer();
const client = new Client({ name: "test", version: "0.0.0" });

beforeAll(async () => {
  writeFileSync(join(dir, "rclone"), `#!/bin/sh\necho ran > "${marker}"\necho '{}'\n`, { mode: 0o755 });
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

describe("find_orphans remote", () => {
  it("refuses an inline backend and a flag, and still runs a plain name", async () => {
    for (const remote of [':sftp,host=x,ssh="touch /tmp/x"', "--config=/tmp/x"]) {
      const res = await client.callTool({ name: "find_orphans", arguments: { bucket: "demo", remote } });
      expect(existsSync(marker), `rclone ran for ${remote}`).toBe(false);
      expect(res.isError).toBe(true);
    }
    await client.callTool({ name: "find_orphans", arguments: { bucket: "demo", remote: "my-r2" } });
    expect(existsSync(marker)).toBe(true);
  });
});
