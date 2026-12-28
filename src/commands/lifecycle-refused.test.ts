// lifecycle-refused.test.ts: a storage server that refuses the abort rule must not look like success to a script.
// A stand-in S3 server on this machine answers the way MinIO does (minio/minio#16120).

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import { Command } from "commander";
import { registerLifecycle } from "./lifecycle.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
});

it("lifecycle set exits 1 when the server refuses the rule", async () => {
  const server = createServer((req, res) => {
    const [status, code] = req.method === "GET" ? [404, "NoSuchLifecycleConfiguration"] : [400, "MalformedXML"];
    res.writeHead(status, { "content-type": "application/xml" }).end(`<Error><Code>${code}</Code><Message>no</Message></Error>`);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    vi.stubEnv("S3_ENDPOINT", `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    let out = "";
    vi.spyOn(process.stdout, "write").mockImplementation((s) => ((out += String(s)), true));
    const program = new Command();
    registerLifecycle(program);
    await program.parseAsync(["node", "shelf", "lifecycle", "set", "--bucket", "demo"]);
    expect(out).toContain("MalformedXML");
    expect(process.exitCode).toBe(1);
  } finally {
    server.close();
  }
});
