import { describe, expect, it } from "vitest";
import {
  MAX_SPAN_DEG,
  MIN_RADIUS,
  STATION_PITCH,
  arcLayout,
  fieldOfView,
  fitCamera,
  frameCamera,
  roomWall,
  stationCorners,
  wallPoint,
  type Vec3,
} from "@/src/lib/stationLayout";

const dist2d = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Project a world point with a lookAt camera; returns NDC-like [x, y]. */
function project(p: Vec3, cam: Vec3, target: Vec3, vfovDeg: number, aspect: number) {
  const f = [target[0] - cam[0], target[1] - cam[1], target[2] - cam[2]];
  const fl = Math.hypot(...f);
  const fw = f.map((v) => v / fl);
  // right = forward × worldUp
  const r = [-fw[2], 0, fw[0]];
  const rl = Math.hypot(...r);
  const rt = r.map((v) => v / rl);
  // up = right × forward
  const up = [
    rt[1] * fw[2] - rt[2] * fw[1],
    rt[2] * fw[0] - rt[0] * fw[2],
    rt[0] * fw[1] - rt[1] * fw[0],
  ];
  const d = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
  const depth = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
  const x = d[0] * rt[0] + d[1] * rt[1] + d[2] * rt[2];
  const y = d[0] * up[0] + d[1] * up[1] + d[2] * up[2];
  const tanV = Math.tan((vfovDeg * Math.PI) / 360);
  return { x: x / (depth * tanV * aspect), y: y / (depth * tanV), depth };
}

describe("arcLayout", () => {
  it("returns nothing for zero agents", () => {
    expect(arcLayout(0).stations).toEqual([]);
  });

  it("puts a single station straight ahead, facing away from the camera", () => {
    const { stations, radius } = arcLayout(1);
    expect(radius).toBe(MIN_RADIUS);
    expect(stations[0].position[0]).toBeCloseTo(0);
    expect(stations[0].position[2]).toBeCloseTo(-MIN_RADIUS);
    expect(stations[0].rotationY).toBeCloseTo(0);
  });

  it.each([2, 4, 6, 12])("keeps %i stations one pitch apart and symmetric", (n) => {
    const { stations } = arcLayout(n);
    for (let i = 1; i < n; i++) {
      // Chord is slightly shorter than the arc length.
      const gap = dist2d(stations[i - 1].position, stations[i].position);
      expect(gap).toBeGreaterThan(STATION_PITCH * 0.95);
      expect(gap).toBeLessThanOrEqual(STATION_PITCH + 1e-9);
    }
    expect(stations[0].position[0]).toBeCloseTo(-stations[n - 1].position[0]);
  });

  it("never opens the arc wider than the maximum span", () => {
    for (const n of [3, 8, 20]) {
      const { stations } = arcLayout(n);
      const span = stations[n - 1].rotationY - stations[0].rotationY;
      expect(Math.abs(span)).toBeLessThanOrEqual((MAX_SPAN_DEG * Math.PI) / 180 + 1e-9);
    }
  });

  it("turns every robot so it faces radially outward", () => {
    for (const { position, rotationY } of arcLayout(5).stations) {
      // Local -Z after rotating about +Y
      const facing = [-Math.sin(rotationY), -Math.cos(rotationY)];
      const outward = [position[0], position[2]];
      const len = Math.hypot(outward[0], outward[1]);
      expect(facing[0]).toBeCloseTo(outward[0] / len);
      expect(facing[1]).toBeCloseTo(outward[1] / len);
    }
  });

  it("keeps neighbouring footprints from overlapping at the backs", () => {
    const [a, b] = arcLayout(6).stations;
    // Back corners sit closest to the centre, where the arc is tightest.
    const backA = stationCorners([a]).filter((c) => c[1] === 0);
    const backB = stationCorners([b]).filter((c) => c[1] === 0);
    const nearest = Math.min(...backA.flatMap((p) => backB.map((q) => dist2d(p, q))));
    expect(nearest).toBeGreaterThan(0.05);
  });
});

describe("fitCamera", () => {
  it.each([
    ["desktop", 16 / 9, 4],
    ["tablet", 4 / 3, 6],
    ["phone portrait", 9 / 19.5, 4],
    ["phone portrait, single agent", 9 / 19.5, 1],
  ])("keeps every station corner in frame on %s", (_label, aspect, n) => {
    const vfov = 40;
    const corners = stationCorners(arcLayout(n).stations);
    const { position, target } = fitCamera(corners, aspect, vfov);

    for (const c of corners) {
      const p = project(c, position, target, vfov, aspect);
      expect(p.depth).toBeGreaterThan(0);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
  });

  it("uses the frame instead of leaving it mostly empty", () => {
    const vfov = 40;
    const aspect = 16 / 9;
    const corners = stationCorners(arcLayout(4).stations);
    const { position, target } = fitCamera(corners, aspect, vfov);
    const extent = Math.max(
      ...corners.map((c) => {
        const p = project(c, position, target, vfov, aspect);
        return Math.max(Math.abs(p.x), Math.abs(p.y));
      }),
    );
    expect(extent).toBeGreaterThan(0.85);
  });

  it("sits behind and above the arc", () => {
    const corners = stationCorners(arcLayout(4).stations);
    const { position, target } = fitCamera(corners, 16 / 9, 40);
    expect(position[1]).toBeGreaterThan(target[1]);
    expect(position[2]).toBeGreaterThan(target[2]);
  });
});

describe("roomWall", () => {
  // An open end of the wall once showed up in the picture on a phone on its side.
  it.each([
    ["phone upright", { width: 402, height: 682 }, { x: 0, y: 64, width: 402, height: 540 }],
    ["phone on its side", { width: 874, height: 336 }, { x: 60, y: 60, width: 754, height: 165 }],
    ["desktop", { width: 1440, height: 810 }, { x: 0, y: 80, width: 1440, height: 635 }],
    ["wide screen", { width: 2560, height: 1000 }, { x: 0, y: 80, width: 2560, height: 820 }],
  ])("ends outside the picture on %s", (_name, canvas, frame) => {
    const aspect = canvas.width / canvas.height;
    const fov = fieldOfView(aspect);
    for (const n of [1, 3, 6, 12]) {
      const layout = arcLayout(n);
      const wall = roomWall(layout);
      const [x, z] = wallPoint(wall, wall.halfSpan);
      for (const points of [stationCorners(layout.stations), stationCorners(layout.stations.slice(-1))]) {
        const { position } = frameCamera(points, canvas, frame, fov, 34);
        const depth = position[2] - z;
        const edge = depth * Math.tan((fov * Math.PI) / 360) * aspect;
        expect(depth <= 0 || x - position[0] > 1.2 * edge).toBe(true);
      }
    }
  });

  it("stands clear of every desk", () => {
    for (const n of [1, 3, 9]) {
      const layout = arcLayout(n);
      const { centreZ, radius } = roomWall(layout);
      for (const [x, , z] of stationCorners(layout.stations)) {
        expect(radius - Math.hypot(x, z - centreZ)).toBeGreaterThan(0.4);
      }
    }
  });
});

describe("frameCamera", () => {
  const canvas = { width: 1600, height: 900 };

  it.each([
    ["full canvas", { x: 0, y: 0, width: 1600, height: 900 }],
    ["panel on the right", { x: 0, y: 70, width: 1200, height: 740 }],
    ["sheet at the bottom", { x: 0, y: 60, width: 1600, height: 350 }],
  ])("keeps the stations inside the free part: %s", (_name, frame) => {
    for (const n of [1, 3, 8]) {
      const { stations } = arcLayout(n);
      for (const set of [stations, stations.slice(-1)]) {
        const points = stationCorners(set);
        const { position, target, offset } = frameCamera(points, canvas, frame, 40);
        for (const point of points) {
          const { x, y } = project(point, position, target, 40, canvas.width / canvas.height);
          const px = ((x + 1) / 2) * canvas.width - offset[0];
          const py = ((1 - y) / 2) * canvas.height - offset[1];
          expect(px).toBeGreaterThanOrEqual(frame.x);
          expect(px).toBeLessThanOrEqual(frame.x + frame.width);
          expect(py).toBeGreaterThanOrEqual(frame.y);
          expect(py).toBeLessThanOrEqual(frame.y + frame.height);
        }
      }
    }
  });

  it("stays finite when the HUD leaves no room", () => {
    const shot = frameCamera(stationCorners(arcLayout(2).stations), canvas, { x: 0, y: 0, width: 0, height: 0 }, 40);
    expect([...shot.position, ...shot.target, ...shot.offset].every(Number.isFinite)).toBe(true);
  });
});
