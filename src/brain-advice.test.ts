// An agent runs the command it reads. `rclone sync` deletes every file at the destination that the source lacks, so the
// brain may name it only to warn against it. The plan `shelf migrate plan` prints is held to the same in properties.test.ts.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const BRAIN = fileURLToPath(new URL("../brain", import.meta.url));

function notes(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return notes(path);
    return name.endsWith(".md") ? [path] : [];
  });
}

describe("advice in the brain", () => {
  it("never tells an agent to migrate with rclone sync", () => {
    const bare = notes(BRAIN).flatMap((path) => {
      const lines = readFileSync(path, "utf8").split("\n");
      return lines.flatMap((line, i) =>
        /rclone sync/.test(line) && !/deletes/.test(lines.slice(i, i + 2).join(" ")) ? [`${path}:${i + 1}`] : [],
      );
    });
    expect(bare).toEqual([]);
  });
});
