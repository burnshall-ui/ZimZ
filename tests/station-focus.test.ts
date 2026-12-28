import { describe, expect, it } from "vitest";
import { chairYaw, focusStep, ramp } from "../src/lib/stationFocus";
import { arcLayout, fitCamera, stationCorners } from "../src/lib/stationLayout";

describe("Control Room selection", () => {
  it("can close mid-turn and clamps both endpoints", () => {
    let p = 0;
    for (let i = 0; i < 36; i++) p = focusStep(p, true, 1 / 60, false);
    expect(p).toBeCloseTo(0.5);
    for (let i = 0; i < 40; i++) p = focusStep(p, false, 1 / 60, false);
    expect(p).toBe(0);
    for (let i = 0; i < 80; i++) p = focusStep(p, true, 1 / 60, false);
    expect(p).toBe(1);
  });

  it("respects reduced motion without a frame delay", () => {
    expect(focusStep(0.25, true, 0, true)).toBe(1);
    expect(focusStep(0.75, false, 0, true)).toBe(0);
  });

  it("keeps all animation weights nonnegative", () => {
    for (let n = 0; n <= 100; n++) {
      const t = n / 100;
      const base = 1 - ramp(t / 0.16);
      const listen = ramp((t - 0.93) / 0.07);
      expect(Math.min(base, listen, 1 - base - listen)).toBeGreaterThanOrEqual(0);
    }
  });

  it("faces the camera horizontally at each seat", () => {
    for (const n of [1, 2, 4, 6, 12]) {
      const { stations } = arcLayout(n);
      for (const aspect of [0.46, 1, 1.94]) {
        const cam = fitCamera(stationCorners(stations), aspect, 40, aspect < 1 ? 58 : 34);
        for (const { position: p, rotationY: yaw } of stations) {
          const dx = cam.position[0] - p[0], dz = cam.position[2] - p[2];
          const x = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
          const z = Math.sin(yaw) * dx + Math.cos(yaw) * dz;
          const gaze = chairYaw(x, z, 1) - 37 * Math.PI / 180;
          const len = Math.hypot(x, z - 0.246);
          expect(-Math.sin(gaze)).toBeCloseTo(x / len);
          expect(-Math.cos(gaze)).toBeCloseTo((z - 0.246) / len);
          expect(chairYaw(x, z, 0)).toBeCloseTo(0);
        }
      }
    }
  });
});
