// upload-head.test.ts — when HEAD fails after the object was stored, the error and the run log must name the
// random key, or nobody can find the object. The network is faked, so this runs with no Docker.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { S3Client } from "@aws-sdk/client-s3";
import { Command } from "commander";
import { registerUpload } from "./upload.js";

beforeEach(() => {
  vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
  vi.stubEnv("S3_ACCESS_KEY_ID", "minioadmin");
  vi.stubEnv("S3_SECRET_ACCESS_KEY", "minioadmin");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("HEAD fails after the upload", () => {
  it("names the stored key in the error and in the run log", async () => {
    let key = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: FormData }) => {
        key = String(init.body.get("key"));
        return new Response(null, { status: 204 });
      }),
    );
    vi.spyOn(S3Client.prototype, "send").mockImplementation((async () => {
      throw new Error("Forbidden");
    }) as unknown as typeof S3Client.prototype.send);

    const program = new Command();
    registerUpload(program);
    const err = await program
      .parseAsync(["upload", "eval/fixtures/hello.png", "--bucket", "demo"], { from: "user" })
      .then(() => null, (e: unknown) => e as Error);

    expect(key).toMatch(/^incoming\//);
    expect(err?.message).toContain(key);
    expect(err?.message).toContain("Forbidden");

    const line = readFileSync("logs/runs.jsonl", "utf8").split("\n").find((l) => l.includes(key));
    expect((JSON.parse(line ?? "{}") as { audit?: { key?: string } }).audit?.key).toBe(key);
  });
});
