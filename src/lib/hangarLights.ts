// ──────────────────────────────────────────────
// Lights that bring the hangar picture to life. They sit exactly on lamps and
// welding spots the picture already shows, given as fractions of the panorama
// it was cut from (tools/backdrop/hangar.jpg, x to the right, y down).
//
// The windows only show a small part of it, so every light says in which view
// it can be seen at all. Free of three.js, so it can be unit-tested.
// ──────────────────────────────────────────────

import { hallPoint, HALL_VIEWS, HALL_WALL } from "@/src/lib/hallBackdrop";
import type { Vec3 } from "@/src/lib/stationLayout";

export type ViewName = "tall" | "wide";
type Spot = [x: number, y: number, views: ViewName | "both"];

/** Part of the view the whole panorama fills, in degrees. */
const SPAN = 96.64;
const HEIGHT = 33.33;
/** How far below the horizon its top edge lies. Same numbers as fit_hangar.py. */
const TOP: Record<ViewName, number> = { tall: -8.5, wide: -11 };

/** What a light does. The numbers are the ones the shader compares with. */
export const KIND = { blink: 0, breathe: 1, weld: 2, spark: 3, star: 4, shuttle: 5 } as const;

const AMBER: Spot[] = [
  [0.1406, 0.3266, "wide"],
  [0.3393, 0.4808, "tall"],
  [0.3519, 0.6167, "tall"],
  [0.3663, 0.3378, "both"],
  [0.3681, 0.4394, "both"],
  [0.6431, 0.4364, "both"],
  [0.6447, 0.6367, "tall"],
  [0.6715, 0.4806, "tall"],
  [0.8199, 0.1963, "wide"],
  [0.8659, 0.3281, "wide"],
];

const CYAN: Spot[] = [
  [0.3634, 0.4443, "both"],
  [0.4050, 0.6570, "tall"],
  [0.4225, 0.4474, "both"],
  [0.4412, 0.1323, "wide"],
  [0.4760, 0.4312, "both"],
  [0.4919, 0.2964, "both"],
  [0.5070, 0.5733, "tall"],
  [0.5726, 0.1318, "wide"],
  [0.5771, 0.6404, "tall"],
  [0.5918, 0.4479, "both"],
  [0.5944, 0.2493, "both"],
  [0.6485, 0.4437, "both"],
];

/** Elbows of the two robot arms at the ship. */
const JOINTS: Spot[] = [[0.434, 0.5484, "tall"], [0.58, 0.5484, "tall"]];
const WELDS: Spot[] = [[0.4705, 0.6137, "tall"], [0.5415, 0.6137, "tall"]];
const DRONES: Spot[] = [[0.2232, 0.3694, "wide"], [0.7512, 0.3435, "wide"]];
const STARS: Spot[] = [
  [0.437, 0.235, "both"], [0.452, 0.3, "both"], [0.447, 0.375, "both"], [0.463, 0.225, "both"],
  [0.461, 0.345, "both"], [0.487, 0.216, "both"], [0.522, 0.219, "both"], [0.545, 0.24, "both"],
  [0.558, 0.3, "both"], [0.551, 0.365, "both"], [0.573, 0.245, "both"], [0.575, 0.335, "both"],
];
/** Middle of the open gate, a distant ship passes through it now and then. */
const GATE: Spot = [0.507, 0.262, "both"];

const SPARKS_PER_WELD = 12;

export interface Light {
  position: Vec3;
  color: string;
  kind: number;
  /** 0…1, so that no two lights beat together. Sparks share it with their weld. */
  phase: number;
  /** Diameter in metres. */
  size: number;
  /** Seconds. */
  period: number;
  seed: number;
}

/** Always the same "random" number for the same light. */
const scatter = (n: number) => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

export function panoramaAngles(view: ViewName, x: number, y: number): [yaw: number, pitch: number] {
  return [(x - 0.5) * SPAN, TOP[view] - y * HEIGHT];
}

export function hangarLights(view: ViewName, wall: number): Light[] {
  const scale = wall / HALL_WALL;
  const eye = HALL_VIEWS[view].eye;
  const lights: Light[] = [];
  const add = (spot: Spot, kind: number, color: string, size: number, period: number, extra: Partial<Light> = {}) => {
    const [x, y, views] = spot;
    if (views !== "both" && views !== view) return;
    const n = lights.length + 1;
    const point = hallPoint(HALL_VIEWS[view], ...panoramaAngles(view, x, y));
    // Slightly in front of the picture, so the two never fight for the same depth
    const position = point.map((k, i) => (eye[i] + (k - eye[i]) * 0.985) * scale) as Vec3;
    lights.push({ position, color, kind, size: size * scale, period, phase: scatter(n), seed: scatter(n + 0.5), ...extra });
  };

  AMBER.forEach((spot, i) => add(spot, KIND.blink, "#ff9a3d", 0.55, 2.6 + scatter(i) * 3));
  CYAN.forEach((spot, i) => add(spot, KIND.breathe, "#35e6ff", 0.7, 4 + scatter(i + 40) * 4));
  JOINTS.forEach((spot) => add(spot, KIND.breathe, "#35e6ff", 0.8, 3.2));
  STARS.forEach((spot, i) => add(spot, KIND.star, "#cfe6ff", 0.16 + 0.12 * scatter(i + 80), 2 + scatter(i + 90) * 3));
  DRONES.forEach(([x, y, views]) => {
    add([x - 0.007, y, views], KIND.blink, "#ff4a3d", 0.4, 1.7);
    add([x + 0.007, y, views], KIND.blink, "#3dff9e", 0.4, 1.7);
  });
  add(GATE, KIND.shuttle, "#fff1d6", 0.3, 41);
  WELDS.forEach((spot, i) => {
    const phase = 0.15 + i * 0.45;
    add(spot, KIND.weld, "#d9b487", 2.1, 7, { phase });
    for (let k = 0; k < SPARKS_PER_WELD; k++) {
      add(spot, KIND.spark, "#ffb457", 0.12, 7, { phase, seed: scatter(i * 50 + k + 200) });
    }
  });
  return lights;
}

/** The energy ring as [u, v, radius u, radius v] in the texture of a view. */
export function energyRing(view: ViewName): [number, number, number, number] {
  const { yaw: side, pitch: [low, high] } = HALL_VIEWS[view];
  const [yaw, pitch] = panoramaAngles(view, 0.507, 0.4482);
  return [
    (yaw / side + 1) / 2,
    (pitch - low) / (high - low),
    (0.0718 * SPAN) / (2 * side),
    (0.0428 * HEIGHT) / (high - low),
  ];
}
