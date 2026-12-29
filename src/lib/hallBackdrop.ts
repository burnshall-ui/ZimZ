// ──────────────────────────────────────────────
// The hall behind the windows is one picture on a curved screen.
//
// The picture is a panorama from the spot the overview camera looks from. It
// is laid over the hall floor and an upright screen where the machines stand,
// so it keeps the right perspective while the camera moves. Free of three.js,
// so it can be unit-tested.
//
// tools/backdrop/fit_hangar.py cuts the pictures, tools/blender/hall_backdrop.py
// renders a template for new ones. Their VIEWS hold the same numbers.
// ──────────────────────────────────────────────

import type { Vec3 } from "@/src/lib/stationLayout";

/** Wall distance the pictures were made for (three agents), larger rooms scale the hall along. */
export const HALL_WALL = 5.45;
/** Hall floor below the room floor. */
export const HALL_FLOOR = -3.6;
/** Distance of the upright screen, just in front of the first machines. */
const SCREEN_RADIUS = 14.2;

export interface HallView {
  image: string;
  eye: Vec3;
  /** Degrees to each side. */
  yaw: number;
  /** Lowest and highest angle in degrees. */
  pitch: [number, number];
}

export const HALL_VIEWS: Record<"tall" | "wide", HallView> = {
  tall: { image: "/backdrops/hall-tall.jpg", eye: [0, 7.5, 6.5], yaw: 28, pitch: [-52, 0] },
  wide: { image: "/backdrops/hall-wide.jpg", eye: [0, 5, 3.8], yaw: 48, pitch: [-52, 3] },
};

/** Where the line of sight from the eye meets the hall floor or the screen. */
export function hallPoint({ eye }: HallView, yawDeg: number, pitchDeg: number): Vec3 {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const dir: Vec3 = [
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  ];
  const a = dir[0] ** 2 + dir[2] ** 2;
  const b = eye[0] * dir[0] + eye[2] * dir[2];
  const c = eye[0] ** 2 + eye[2] ** 2 - SCREEN_RADIUS ** 2;
  const toScreen = (-b + Math.sqrt(b * b - a * c)) / a;
  const toFloor = dir[1] < 0 ? (HALL_FLOOR - eye[1]) / dir[1] : Infinity;
  const t = Math.min(toScreen, toFloor);
  return [eye[0] + t * dir[0], eye[1] + t * dir[1], eye[2] + t * dir[2]];
}

export interface HallMesh {
  positions: number[];
  uvs: number[];
  indices: number[];
}

export function hallMesh(view: HallView, wall: number, columns = 48, rows = 40): HallMesh {
  const scale = wall / HALL_WALL;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const [low, high] = view.pitch;
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const u = column / columns;
      const v = row / rows;
      const point = hallPoint(view, (2 * u - 1) * view.yaw, low + v * (high - low));
      positions.push(...point.map((k) => k * scale));
      uvs.push(u, v);
      if (row === rows || column === columns) continue;
      const i = row * (columns + 1) + column;
      const above = i + columns + 1;
      indices.push(i, i + 1, above + 1, i, above + 1, above);
    }
  }
  return { positions, uvs, indices };
}
