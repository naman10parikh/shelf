// presigner-blank-endpoint.test.ts: a blank R2_ENDPOINT must not hide R2_ACCOUNT_ID or send files to AWS (O-22).

import { describe, it, expect, vi, afterEach } from "vitest";
import { resolveTarget } from "./presigner.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("resolveTarget with a blank R2_ENDPOINT", () => {
  it("derives the R2 endpoint from the account id, even when AWS keys are set", () => {
    vi.stubEnv("S3_ENDPOINT", "");
    vi.stubEnv("R2_ENDPOINT", "");
    vi.stubEnv("R2_ACCOUNT_ID", "acct");
    vi.stubEnv("R2_ACCESS_KEY_ID", "dummy");
    vi.stubEnv("R2_SECRET_ACCESS_KEY", "dummy");
    vi.stubEnv("AWS_ACCESS_KEY_ID", "dummy");
    vi.stubEnv("AWS_SECRET_ACCESS_KEY", "dummy");

    const target = resolveTarget();
    expect(target.backend).toBe("r2");
    expect(target.endpoint).toBe("https://acct.r2.cloudflarestorage.com");
  });
});
