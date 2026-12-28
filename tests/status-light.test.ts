import { describe, expect, it } from "vitest";
import { statusLight } from "@/src/lib/statusLight";

describe("statusLight", () => {
  it("makes every active status far brighter than idle", () => {
    const idle = statusLight("idle", 0, false);
    for (const status of ["working", "collaborating", "waiting"] as const) {
      for (let t = 0; t < 4; t += 0.1) {
        const light = statusLight(status, t, false);
        expect(light.lamp).toBeGreaterThan(idle.lamp * 1.5);
        expect(light.pool).toBeGreaterThan(idle.pool * 3);
        expect(light.lamp).toBeLessThanOrEqual(1);
        expect(light.pool).toBeLessThanOrEqual(1);
      }
    }
  });

  it("only moves while waiting, and not with reduced motion", () => {
    expect(statusLight("waiting", 0.4, false).pool).toBeGreaterThan(statusLight("waiting", 1.2, false).pool * 2);
    expect(statusLight("waiting", 0.5, true)).toEqual(statusLight("waiting", 1.5, true));
    expect(statusLight("working", 0.5, false)).toEqual(statusLight("working", 1.5, false));
  });
});
