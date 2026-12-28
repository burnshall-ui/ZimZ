import { describe, expect, it } from "vitest";
import { glideStep, restAt } from "@/src/lib/glide";

const FRAME = 1 / 60;

/** Speed per frame while moving 0 → 10, with an optional new goal on the way. */
function run(frames: number, goalAt: (frame: number) => number) {
  let glide = restAt([0]);
  const speeds = [0];
  for (let i = 0; i < frames; i++) {
    glide = glideStep(glide, [goalAt(i)], FRAME, 0.5);
    speeds.push(glide.velocity[0]);
  }
  return { end: glide.value[0], speeds };
}

const biggestStep = (speeds: number[]) =>
  Math.max(...speeds.slice(1).map((v, i) => Math.abs(v - speeds[i])));

describe("glideStep", () => {
  it("arrives without overshooting", () => {
    let glide = restAt([0]);
    for (let i = 0; i < 240; i++) {
      glide = glideStep(glide, [10], FRAME, 0.5);
      expect(glide.value[0]).toBeLessThanOrEqual(10);
    }
    expect(glide.value[0]).toBeCloseTo(10, 3);
  });

  it("starts gently instead of at full speed", () => {
    const { speeds } = run(120, () => 10);
    expect(speeds[1]).toBeLessThan(Math.max(...speeds) * 0.25);
  });

  it("takes a new goal on the way without a jolt", () => {
    const steady = run(120, () => 10);
    const changed = run(240, (i) => (i < 13 ? 10 : 14));
    // The harshest moment stays in the range of a normal start.
    expect(biggestStep(changed.speeds)).toBeLessThan(biggestStep(steady.speeds) * 1.05);
    expect(changed.end).toBeCloseTo(14, 1);
  });

  it("does not depend on the frame rate", () => {
    let slow = restAt([0]);
    let fast = restAt([0]);
    for (let i = 0; i < 10; i++) slow = glideStep(slow, [10], 0.05, 0.5);
    for (let i = 0; i < 100; i++) fast = glideStep(fast, [10], 0.005, 0.5);
    expect(slow.value[0]).toBeCloseTo(fast.value[0], 8);
  });
});
