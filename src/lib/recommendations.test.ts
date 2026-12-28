// recommendations.test.ts: every object has a "constructor", which is no workload.

import { expect, it } from "vitest";
import { WORKLOADS, pickBackend } from "./recommendations.js";

it("gives no recommendation for a name that is not a workload", () => {
  for (const name of ["constructor", "toString", "__proto__", "hot", ""]) expect(pickBackend(name), name).toBeNull();
  for (const name of WORKLOADS) expect(pickBackend(name)?.backend, name).toBeTruthy();
});
