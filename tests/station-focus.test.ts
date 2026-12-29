import { describe, expect, it } from "vitest";
import {
  QUESTION_SECONDS,
  chairShare,
  chairTarget,
  focusStep,
  isSpeaking,
  nearestTurn,
  raiseStep,
  ramp,
} from "../src/lib/stationFocus";
import { arcLayout, fitCamera, stationCorners } from "../src/lib/stationLayout";

const chairYaw = (x: number, z: number, progress: number) => chairTarget(x, z) * chairShare(progress);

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

describe("talking to a colleague", () => {
  it("turns the short way, to either side", () => {
    const { stations } = arcLayout(3);
    const [left, middle, right] = stations.map((s) => s.position);
    for (const other of [left, right]) {
      const target = chairTarget(other[0] - middle[0], other[2] - middle[2]);
      const turn = nearestTurn(target, 0);
      expect(Math.abs(turn)).toBeLessThanOrEqual(Math.PI);
      expect(Math.cos(turn)).toBeCloseTo(Math.cos(target));
      expect(Math.sin(turn)).toBeCloseTo(Math.sin(target));
    }
  });

  it("lets only one of them speak at a time", () => {
    for (let t = 0; t < 10; t += 0.5) {
      expect(isSpeaking("asks", t)).toBe(!isSpeaking("answers", t));
    }
    expect(isSpeaking("asks", 0)).toBe(true);
    expect(isSpeaking("answers", QUESTION_SECONDS)).toBe(true);
  });
});

describe("asking for a decision", () => {
  it("keeps the arm up until the answer, then lowers it", () => {
    let raised = 0;
    for (let i = 0; i < 60; i++) raised = raiseStep(raised, true, 1 / 60, false);
    expect(raised).toBe(1);
    for (let i = 0; i < 600; i++) raised = raiseStep(raised, true, 1 / 60, false);
    expect(raised).toBe(1);
    for (let i = 0; i < 60; i++) raised = raiseStep(raised, false, 1 / 60, false);
    expect(raised).toBe(0);
    expect(raiseStep(0, true, 0, true)).toBe(1);
  });
});
