// lifecycle.ts — the abort-incomplete-multipart rule, shared by `shelf lifecycle set` and the MCP tool (O-17 / S11).
//
// PutBucketLifecycleConfiguration replaces the WHOLE configuration, so sending one rule would silently delete
// every other rule on the bucket. Read the current rules first and send them back with ours. Any read failure
// other than "no configuration yet" throws BEFORE the write, so a bucket we cannot read is never overwritten.

import {
  GetBucketLifecycleConfigurationCommand,
  PutBucketLifecycleConfigurationCommand,
  type GetBucketLifecycleConfigurationCommandOutput,
  type LifecycleRule,
} from "@aws-sdk/client-s3";
import type { ResolvedTarget } from "./presigner.js";

export const ABORT_RULE_ID = "shelf-abort-incomplete-multipart";

export interface AbortRuleResult {
  rule: LifecycleRule;
  /** How many other rules were already on the bucket and were kept. */
  keptRules: number;
}

/** Add (or update) shelf's abort rule on a bucket, keeping every other lifecycle rule. */
export async function setAbortRule(target: ResolvedTarget, bucket: string, days: number): Promise<AbortRuleResult> {
  let current: Partial<GetBucketLifecycleConfigurationCommandOutput> = {};
  try {
    current = await target.client.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }));
  } catch (err) {
    // A bucket with no lifecycle configuration answers with this error: there is nothing to keep.
    if ((err as { name?: string }).name !== "NoSuchLifecycleConfiguration") throw err;
  }
  const kept = (current.Rules ?? []).filter((r) => r.ID !== ABORT_RULE_ID);
  const rule: LifecycleRule = {
    ID: ABORT_RULE_ID,
    Status: "Enabled",
    Filter: { Prefix: "" },
    AbortIncompleteMultipartUpload: { DaysAfterInitiation: days },
  };
  await target.client.send(
    new PutBucketLifecycleConfigurationCommand({
      Bucket: bucket,
      LifecycleConfiguration: { Rules: [...kept, rule] },
      // Also a bucket-wide setting that a write without it would reset to the default.
      ...(current.TransitionDefaultMinimumObjectSize
        ? { TransitionDefaultMinimumObjectSize: current.TransitionDefaultMinimumObjectSize }
        : {}),
    }),
  );
  return { rule, keptRules: kept.length };
}
