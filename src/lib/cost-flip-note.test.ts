// cost-flip-note.test.ts: the zero-egress note must say which providers R2 storage costs more than. The same
// estimate shows R2 below S3, so a premium with no name attached contradicts it.

import { describe, it, expect } from "vitest";
import { estimateCost } from "./cost.js";

describe("estimateCost at zero egress", () => {
  it("names B2/Wasabi as the comparison for the R2 storage premium", () => {
    const est = estimateCost(0, 200);
    expect(est.cheaperForThisWorkload).toBe("r2");
    expect(est.flipNote).toContain("storage premium over B2/Wasabi");
  });
});
