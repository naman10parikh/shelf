// lifecycle.test.ts — setting the abort rule must never delete the bucket's other lifecycle rules. The S3
// client's send is faked, so this runs with no network and no Docker.

import { describe, it, expect, vi } from "vitest";
import { S3Client, type LifecycleRule } from "@aws-sdk/client-s3";
import { ABORT_RULE_ID, setAbortRule } from "./lifecycle.js";
import type { ResolvedTarget } from "./presigner.js";

type SentCommand = {
  constructor: { name: string };
  input: { LifecycleConfiguration?: { Rules?: LifecycleRule[] }; TransitionDefaultMinimumObjectSize?: string };
};

/** A target whose lifecycle read is `onGet`; `puts` collects every write. */
function fakeTarget(onGet: () => unknown): { target: ResolvedTarget; puts: SentCommand["input"][] } {
  const client = new S3Client({
    region: "us-east-1",
    endpoint: "http://localhost:9000",
    forcePathStyle: true,
    credentials: { accessKeyId: "minioadmin", secretAccessKey: "minioadmin" },
  });
  const puts: SentCommand["input"][] = [];
  vi.spyOn(client, "send").mockImplementation((async (cmd: SentCommand) => {
    if (cmd.constructor.name === "GetBucketLifecycleConfigurationCommand") return onGet();
    puts.push(cmd.input);
    return {};
  }) as unknown as typeof client.send);
  return { target: { backend: "s3", region: "us-east-1", client }, puts };
}

function namedError(name: string): Error {
  return Object.assign(new Error(name), { name });
}

describe("setAbortRule keeps the bucket's other lifecycle rules", () => {
  it("sends existing rules back, and updates its own rule instead of adding a second one", async () => {
    const expireLogs: LifecycleRule = {
      ID: "expire-logs",
      Status: "Enabled",
      Filter: { Prefix: "logs/" },
      Expiration: { Days: 30 },
    };
    const oldAbort: LifecycleRule = {
      ID: ABORT_RULE_ID,
      Status: "Enabled",
      Filter: { Prefix: "" },
      AbortIncompleteMultipartUpload: { DaysAfterInitiation: 7 },
    };
    const { target, puts } = fakeTarget(() => ({
      Rules: [expireLogs, oldAbort],
      TransitionDefaultMinimumObjectSize: "varies_by_storage_class",
    }));

    const result = await setAbortRule(target, "demo", 3);

    expect(result.keptRules).toBe(1);
    expect(puts).toHaveLength(1);
    expect(puts[0]?.LifecycleConfiguration?.Rules).toEqual([expireLogs, result.rule]);
    expect(result.rule.AbortIncompleteMultipartUpload?.DaysAfterInitiation).toBe(3);
    expect(puts[0]?.TransitionDefaultMinimumObjectSize).toBe("varies_by_storage_class");
  });

  it("sets the rule on a bucket that has no lifecycle configuration yet", async () => {
    const { target, puts } = fakeTarget(() => {
      throw namedError("NoSuchLifecycleConfiguration");
    });

    const result = await setAbortRule(target, "demo", 7);

    expect(result.keptRules).toBe(0);
    expect(puts[0]?.LifecycleConfiguration?.Rules).toEqual([result.rule]);
  });

  it("writes nothing when the current rules cannot be read", async () => {
    const { target, puts } = fakeTarget(() => {
      throw namedError("AccessDenied");
    });

    await expect(setAbortRule(target, "demo", 7)).rejects.toThrow("AccessDenied");
    expect(puts).toHaveLength(0);
  });
});
