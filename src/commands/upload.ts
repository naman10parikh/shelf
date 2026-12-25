// upload.ts — `shelf upload <file>` — THE BAR.
//
// validate (magic bytes + size — O-02/O-13) → presign POST policy, or PUT on R2 (size-bounded — S6) → upload → HEAD
// re-validate size/integrity server-side (the load-bearing gate; MinIO doesn't reliably honor POST
// content-length-range, §0.4, so HEAD is the gate that works on any S3-compatible target — O-02). Random
// immutable key if --key omitted (O-03/P-12). On oversize/invalid, the object is deleted and exit is
// non-zero (acceptance steps 4/5/6).

import type { Command } from "commander";
import { readFile } from "node:fs/promises";
import { HeadObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { emit, failFrom, fail } from "../lib/output.js";
import { withRun } from "../lib/observability.js";
import { resolveTarget, presignPost, presignPut } from "../lib/presigner.js";
import { validateBytes } from "../lib/validate.js";
import { wholeNumber } from "./presign.js";
import { assertSafeKey, randomKey, safeExtension } from "../lib/keys.js";

export function registerUpload(program: Command): void {
  program
    .command("upload <file>")
    .description("the bar: validate → presign POST (PUT on R2) → upload → HEAD re-validate (random key if --key omitted)")
    .requiredOption("--bucket <bucket>", "target bucket")
    .option("--key <key>", "object key (random immutable key if omitted — O-03)")
    .option("--max-bytes <n>", "max upload size in bytes (enforced by POST policy AND HEAD re-validation)", wholeNumber("--max-bytes", "bytes"), 25 * 1024 * 1024)
    .option("--allow <types>", "comma-separated allowed types", (v) => v.split(","))
    .option("--content-type <prefix>", "content-type prefix to enforce (e.g. image/)")
    .action(async (file: string, opts: { bucket: string; key?: string; maxBytes: number; allow?: string[]; contentType?: string }) => {
      await withRun("upload", [file, "--bucket", opts.bucket], async ({ setAudit, recordToolCall }) => {
        // (1) Read + validate locally FIRST — reject fake.png / evil.svg before touching the network.
        let bytes: Buffer;
        try {
          bytes = await readFile(file);
        } catch (err) {
          fail(`cannot read file '${file}': ${err instanceof Error ? err.message : String(err)}`, "READ_FAILED");
        }
        const validation = await validateBytes(bytes, {
          maxBytes: opts.maxBytes,
          ...(opts.allow ? { allow: opts.allow } : {}),
        });
        if (!validation.ok) {
          fail(`upload rejected by local validation: ${validation.reasons.join("; ")}`, "VALIDATION_FAILED");
        }

        const target = resolveTarget();
        if (opts.key !== undefined) assertSafeKey(opts.key);
        // The extension comes from the detected type, never the user's filename: a PNG named photo.html is not a .html.
        const key = opts.key ?? randomKey(`file.${validation.detectedType}`, "incoming/");
        const contentTypePrefix = opts.contentType ?? "";
        const mime = validation.detectedMime ?? "application/octet-stream";
        if (!mime.startsWith(contentTypePrefix)) {
          fail(`upload rejected by local validation: detected type '${mime}' does not match --content-type '${contentTypePrefix}'`, "VALIDATION_FAILED");
        }

        // (2) Presign a POST policy bounded by max-bytes (S6).
        //     R2 does not support presigned POST forms, so it gets a PUT. A PUT cannot bound size: the local check above
        //     and the HEAD check below do.
        const ttlSeconds = 10 * 60;
        const signed =
          target.backend === "r2"
            ? await presignPut({ target, bucket: opts.bucket, key, contentType: mime, ttlSeconds })
            : await presignPost({
                target,
                bucket: opts.bucket,
                key,
                maxBytes: opts.maxBytes,
                contentTypePrefix: mime, // always sign the real detected type, never the bare --content-type prefix
                ttlSeconds,
              });

        // (3) Upload via the signed form or URL (direct-to-bucket; no bytes through a server — O-08).
        recordToolCall();
        // Record the key BEFORE the upload: if a later step fails, the log still says where the object is.
        setAudit({ key, backend: target.backend, signedUrlTtlSeconds: signed.expiresInSeconds });
        let res: Response;
        if (signed.method === "PUT") {
          res = await fetch(signed.url, { method: "PUT", headers: signed.signedHeaders, body: new Uint8Array(bytes) });
        } else {
          const form = new FormData();
          for (const [k, v] of Object.entries(signed.fields)) form.append(k, v);
          const ext = safeExtension(file);
          form.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), `upload${ext}`);
          res = await fetch(signed.url, { method: "POST", body: form });
        }
        if (!(res.status === 200 || res.status === 201 || res.status === 204)) {
          const body = await res.text().catch(() => "");
          fail(`upload ${signed.method} failed with HTTP ${res.status}: ${body.slice(0, 300)}`, "UPLOAD_FAILED");
        }

        // (4) HEAD re-validate size server-side — the load-bearing gate (works even where POST policy
        //     isn't honored, e.g. MinIO — §0.4). If oversize, DELETE the object and fail (acceptance #4).
        recordToolCall();
        const head = await target.client.send(new HeadObjectCommand({ Bucket: opts.bucket, Key: key })).catch((err: unknown) =>
          fail(
            `uploaded ${opts.bucket}/${key}, but HEAD re-validation failed, so the object is NOT confirmed: ${err instanceof Error ? err.message : String(err)}`,
            "HEAD_FAILED",
          ),
        );
        const serverSize = head.ContentLength ?? -1;
        setAudit({ key, sizeBytes: serverSize, backend: target.backend, signedUrlTtlSeconds: signed.expiresInSeconds });

        if (serverSize < 0) {
          fail("HEAD re-validation could not read ContentLength — refusing to confirm the upload", "HEAD_FAILED");
        }
        if (serverSize > opts.maxBytes) {
          recordToolCall();
          const outcome = await target.client.send(new DeleteObjectCommand({ Bucket: opts.bucket, Key: key })).then(
            () => "object deleted",
            (err: unknown) => `DELETE FAILED, the object is still in the bucket: ${err instanceof Error ? err.message : String(err)}`,
          );
          fail(
            `HEAD re-validation REJECTED oversize object: server size ${serverSize} > max ${opts.maxBytes} bytes (${outcome}). ` +
              "This is why HEAD re-validation is load-bearing — POST content-length-range is not honored on every S3-compatible target (§0.4).",
            "OVERSIZE",
          );
        }
        if (serverSize !== bytes.length) {
          // Not deleted: with an explicit --key, the stored object may be another run's upload.
          fail(
            `HEAD re-validation failed: server size ${serverSize} != local size ${bytes.length} for ${opts.bucket}/${key} (truncated, or another upload wrote the same key). The object is still in the bucket.`,
            "SIZE_MISMATCH",
          );
        }

        emit(
          {
            ok: true,
            bucket: opts.bucket,
            key,
            backend: target.backend,
            localBytes: bytes.length,
            serverBytes: serverSize,
            detectedType: validation.detectedType,
            headRevalidated: true,
          },
          `✓ uploaded ${file} → ${opts.bucket}/${key} (${serverSize} bytes, HEAD-revalidated, ${target.backend})`,
        );
      }).catch(failFrom);
    });
}
