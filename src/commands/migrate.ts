// migrate.ts — `shelf migrate plan --from --to` (O-24 / P-27 / P-37).
//
// The plan copies and never deletes: `rclone sync` would remove every file at the destination that the source does not have.
// Emits an rclone-driven migration plan that BUDGETS THE ONE-TIME EXIT EGRESS (the un-budgeted surprise:
// leaving S3 pays $0.09/GB once on the full dataset — NixOS ≈ $32K, P-27) and FLAGS the control-plane
// features that won't port ("S3-compatible" is a data-plane promise only — P-37). The data plane moves;
// the control plane (events, lifecycle tiering, IAM condition keys, cross-region replication) does not.

import type { Command } from "commander";
import { emit, fail, failFrom } from "../lib/output.js";
import { withRun } from "../lib/observability.js";
import { parseGb } from "../lib/cost.js";

const S3_EGRESS_PER_GB = 0.09; // directional (O-28)

const CONTROL_PLANE_GAPS: Record<string, string[]> = {
  r2: ["S3 event notifications (R2 has none — rebuild via the uploader notifying a queue)", "S3 lifecycle tiering / Glacier-IA (no equivalent)", "s3: IAM condition keys", "cross-region replication"],
  b2: ["partial S3-compat — verify conditional writes (If-None-Match) + object-lock per your needs", "S3 event notifications"],
  tigris: ["partial S3-compat — verify the exact S3 calls you depend on", "S3 event notifications"],
};

/** Refuse a place with no bucket ("s3:", from an unset variable): rclone would take every bucket of that provider. */
function assertPlace(flag: string, place: string): void {
  if (!/^\w[^:]*:[/ ]*[^/ ]/.test(place) || /[\x00-\x1f\x7f]/.test(place)) fail(`${flag} must name a provider and a bucket, such as s3:my-bucket (got '${place}')`, "BAD_PLACE");
}

/** One shell word: quoted when it holds anything a shell would read. */
function word(s: string): string {
  return /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`;
}

export function registerMigrate(program: Command): void {
  const migrate = program.command("migrate").description("cross-provider migration (rclone-driven)");

  migrate
    .command("plan")
    .description("emit an rclone migration plan + the one-time exit-egress budget + control-plane gaps")
    .requiredOption("--from <provider:bucket>", "source, e.g. s3:my-bucket")
    .requiredOption("--to <provider:bucket>", "destination, e.g. r2:my-bucket")
    .option("--storage-gb <n>", "stored data in GB (to budget the one-time exit egress)", (v) => parseGb(v))
    .action(async (opts: { from: string; to: string; storageGb?: number }) => {
      await withRun("migrate plan", [opts.from, opts.to], async () => {
        assertPlace("--from", opts.from);
        assertPlace("--to", opts.to);
        if (opts.from.replace(/\/+$/, "") === opts.to.replace(/\/+$/, "")) fail(`--from and --to are the same place: ${opts.from}`, "BAD_PLACE");
        const [from, to] = [word(opts.from), word(opts.to)];
        const toBucket = opts.to.slice(opts.to.indexOf(":") + 1).replace(/^\/+/, "").split("/")[0] ?? "";
        const fromProvider = opts.from.split(":")[0]?.toLowerCase() ?? "";
        const toProvider = opts.to.split(":")[0]?.toLowerCase() ?? "";
        const exitEgressUsd = fromProvider === "s3" && opts.storageGb !== undefined ? round(opts.storageGb * S3_EGRESS_PER_GB) : null;
        const gaps = CONTROL_PLANE_GAPS[toProvider] ?? [`verify the destination's S3-compatibility for the exact control-plane features you use (P-37)`];

        const steps = [
          `rclone copy ${from} ${to} --progress --transfers 16 --checkers 32`,
          "# copy deletes nothing, but it replaces a file of the same name that differs. Do not use rclone sync here: it deletes every file at the destination that the source does not have",
          `# verify: rclone check --one-way ${from} ${to}`,
          `# then set the day-one lifecycle rule on the destination: shelf lifecycle set --bucket ${word(toBucket)}`,
        ];

        emit(
          {
            from: opts.from,
            to: opts.to,
            rcloneSteps: steps,
            oneTimeExitEgressUsd: exitEgressUsd,
            exitEgressNote:
              fromProvider === "s3"
                ? `Leaving S3 pays $${S3_EGRESS_PER_GB}/GB ONCE on the full dataset — BUDGET IT (P-27). ${exitEgressUsd === null ? "Pass --storage-gb for the number." : `≈ $${exitEgressUsd} for ${opts.storageGb} GB.`}`
                : "Source is not S3 — exit-egress may still apply; check the source provider's egress pricing.",
            controlPlaneGaps: gaps,
            caveat: "'S3-compatible' moves the DATA plane only (GET/PUT/multipart/presign). The control plane above does NOT port — rebuild it on the target (P-37). Numbers directional (O-28).",
          },
          `migrate ${opts.from} → ${opts.to}\n  steps:\n    ${steps.join("\n    ")}\n  one-time exit egress: ${exitEgressUsd === null ? "(pass --storage-gb)" : `$${exitEgressUsd}`}\n  control-plane that WON'T port:\n    - ${gaps.join("\n    - ")}`,
        );
      }).catch(failFrom);
    });
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
