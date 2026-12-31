// presign-r2.test.ts: Cloudflare R2 takes no presigned POST forms, so every way to get an upload link must give a PUT
// there: the command, the MCP tool and the five-stage flow. Signing is local and the network is faked: runs offline.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { Command } from "commander";
import { S3Client } from "@aws-sdk/client-s3";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerPresign } from "./commands/presign.js";
import { runUploadFlow } from "./dispatch/upload-flow.js";
import { setJsonMode } from "./lib/output.js";
import { buildServer } from "./mcp/server.js";

const FIXTURE = "eval/fixtures/hello.png";
let out = "";

beforeEach(() => {
  out = "";
  vi.stubEnv("S3_ENDPOINT", "");
  vi.stubEnv("R2_ENDPOINT", "");
  vi.stubEnv("R2_ACCOUNT_ID", "acct");
  vi.stubEnv("R2_ACCESS_KEY_ID", "x");
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "x");
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    out += String(chunk);
    return true;
  }) as unknown as typeof process.stdout.write);
  setJsonMode(true);
});

afterEach(() => {
  setJsonMode(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function presign(...flags: string[]): Promise<void> {
  const program = new Command();
  registerPresign(program);
  await program.parseAsync(["presign", "upload", "--bucket", "demo", "--key", "a.png", ...flags], { from: "user" });
}

describe("upload links on R2", () => {
  it("the command gives a PUT without being asked, and says that nothing bounds the size", async () => {
    await presign("--content-type", "image/png");
    const link = JSON.parse(out);
    expect(link).toMatchObject({ method: "PUT", backend: "r2", signedHeaders: { "Content-Type": "image/png" } });
    expect(link.fields).toBeUndefined();
    expect(link.warnings[0]).toContain("R2 TAKES NO POST FORMS");
  });

  it("the command refuses a type prefix, which a PUT cannot sign", async () => {
    await expect(presign("--content-type", "image/")).rejects.toThrow("one exact type");
    expect(JSON.parse(out)).toMatchObject({ ok: false, code: "BAD_TYPE" });
  });

  it("the MCP tool gives a PUT too", async () => {
    const [mine, theirs] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0" });
    await Promise.all([buildServer().connect(theirs), client.connect(mine)]);
    const res = await client.callTool({ name: "presign_upload", arguments: { bucket: "demo", key: "a.png" } });
    await client.close();
    expect(res.structuredContent).toMatchObject({ method: "PUT", backend: "r2" });
  });

  it("the five-stage flow uploads with that PUT", async () => {
    const bytes = readFileSync(FIXTURE);
    const methods: string[] = [];
    // Like R2: a POST form is refused, a PUT is stored, and a GET reads it back.
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: { method?: string }) => {
      methods.push(init?.method ?? "GET");
      if (init?.method === "POST") return new Response(null, { status: 501 });
      return new Response(init?.method === "PUT" ? null : new Uint8Array(bytes), { status: 200 });
    }));
    vi.spyOn(S3Client.prototype, "send").mockImplementation((async () => ({ ContentLength: bytes.length })) as never);
    const result = await runUploadFlow(FIXTURE, { bucket: "demo", key: "a.png" });
    expect(result.error).toBeUndefined();
    expect(result.stages.map((s) => s.stage)).toEqual(["presign", "upload", "head", "validate", "confirm"]);
    expect(methods).toEqual(["PUT", "GET"]);
  });
});
