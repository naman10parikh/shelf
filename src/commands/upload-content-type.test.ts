// upload-content-type.test.ts: a content-type prefix (image/) must never be signed or stored as the exact type, and
// `shelf upload` must refuse a file that does not match it. The presigning is real; the network is faked (fetch + the
// S3 client's send), so this runs with no Docker.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Command } from "commander";
import { readFileSync } from "node:fs";
import { S3Client } from "@aws-sdk/client-s3";
import { registerUpload } from "./upload.js";
import { presignPost, resolveTarget } from "../lib/presigner.js";

const FIXTURE = "eval/fixtures/hello.png";
let posted: FormData[] = [];

beforeEach(() => {
  posted = [];
  vi.stubEnv("S3_ENDPOINT", "http://localhost:9000");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: FormData }) => {
      posted.push(init.body);
      return new Response(null, { status: 204 });
    }),
  );
  const size = readFileSync(FIXTURE).length;
  vi.spyOn(S3Client.prototype, "send").mockImplementation((async () => ({
    ContentLength: size,
  })) as unknown as typeof S3Client.prototype.send);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function upload(contentType: string): Promise<void> {
  const program = new Command();
  registerUpload(program);
  await program.parseAsync(["node", "shelf", "upload", FIXTURE, "--bucket", "demo", "--content-type", contentType]);
}

function presign(contentTypePrefix: string) {
  return presignPost({ target: resolveTarget(), bucket: "demo", key: "a.png", maxBytes: 1024, contentTypePrefix, ttlSeconds: 60 });
}

/** The conditions in a signed (base64) policy. */
function signedConditions(policy: unknown): unknown[] {
  return (JSON.parse(Buffer.from(String(policy), "base64").toString("utf8")) as { conditions: unknown[] }).conditions;
}

describe("shelf upload --content-type", () => {
  it("sends and signs the file's real type for a prefix", async () => {
    await upload("image/");

    const form = posted[0] as FormData;
    expect(form.getAll("Content-Type")).toEqual(["image/png"]);
    expect(signedConditions(form.get("Policy"))).toContainEqual({ "Content-Type": "image/png" });
    expect(signedConditions(form.get("Policy"))).not.toContainEqual({ "Content-Type": "image/" });
  });

  it("refuses a file whose real type does not match, before any upload", async () => {
    await expect(upload("application/pdf")).rejects.toThrow("does not match --content-type");
    expect(posted).toHaveLength(0);
  });
});

describe("presignPost content type", () => {
  it("signs a bare prefix only as starts-with, and says the client must add the type", async () => {
    const post = await presign("image/");

    expect(post.fields).not.toHaveProperty("Content-Type");
    expect(signedConditions(post.fields.Policy)).toContainEqual(["starts-with", "$Content-Type", "image/"]);
    expect(signedConditions(post.fields.Policy)).not.toContainEqual({ "Content-Type": "image/" });
    expect(post.warnings.join(" ")).toContain("Add a Content-Type form field");
  });

  it("still signs a full type as an exact match", async () => {
    const post = await presign("image/png");

    expect(post.fields["Content-Type"]).toBe("image/png");
    expect(signedConditions(post.fields.Policy)).toContainEqual({ "Content-Type": "image/png" });
  });
});
