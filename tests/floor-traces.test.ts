import { describe, expect, it } from "vitest";
import { floorTraces, logoPlace, RING_INSET, traceMesh, type Polar } from "@/src/lib/floorTraces";
import { arcLayout } from "@/src/lib/stationLayout";

const flat = ([r, a]: Polar) => [r * Math.sin(a), -r * Math.cos(a)];

function cross(a: number[], b: number[], c: number[], d: number[]) {
  const side = (p: number[], q: number[], r: number[]) =>
    Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

describe("floor traces", () => {
  it.each([1, 2, 3, 4, 5, 6, 9, 12])("never cross with %i desks", (n) => {
    const traces = floorTraces(arcLayout(n)).map((trace) => trace.map(flat));
    for (let i = 0; i < traces.length; i++) {
      for (let j = i + 1; j < traces.length; j++) {
        for (let a = 1; a < traces[i].length; a++) {
          for (let b = 1; b < traces[j].length; b++) {
            expect(cross(traces[i][a - 1], traces[i][a], traces[j][b - 1], traces[j][b])).toBe(false);
          }
        }
      }
    }
  });

  it.each([1, 3, 9])("end right at the desks with %i of them", (n) => {
    const layout = arcLayout(n);
    floorTraces(layout).forEach((trace, i) => {
      const [r, angle] = trace[trace.length - 1];
      expect(angle).toBeCloseTo(-layout.stations[i].rotationY);
      expect(layout.radius - r).toBeCloseTo(0.46);
    });
  });

  it.each([1, 3, 9])("keep clear of the name with %i desks", (n) => {
    const layout = arcLayout(n);
    const { inner, outer, halfAngle } = logoPlace(layout);
    expect(outer).toBeLessThan(layout.radius - RING_INSET);
    for (const [r, angle] of floorTraces(layout).flat()) {
      expect(r > inner && r < outer && Math.abs(angle) < halfAngle).toBe(false);
    }
  });

  it("measures the way along each trace for the pulses", () => {
    const { positions, coords, indices } = traceMesh(floorTraces(arcLayout(3)), 0.1);
    expect(coords.length / 4).toBe(positions.length / 3);
    expect(Math.max(...indices)).toBeLessThan(positions.length / 3);
    for (let i = 0; i < coords.length; i += 4) expect(coords[i]).toBeGreaterThanOrEqual(0);
  });
});
