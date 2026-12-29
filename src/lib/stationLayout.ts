// ──────────────────────────────────────────────
// Control Room geometry, kept free of three.js so it can be unit-tested.
//
// Coordinates are glTF/three.js: +Y up, the camera looks toward -Z.
// A station's robot faces local -Z (towards its monitors) and its back
// points to +Z. Footprint measured from ZIMZ-Operator.glb.
// ──────────────────────────────────────────────

export type Vec3 = [number, number, number];

/** Axis-aligned footprint of one station in its local frame (metres). */
export const STATION_BOUNDS = {
  min: [-0.7, 0, -1.139] as Vec3,
  max: [0.7, 1.347, 0.451] as Vec3,
};

/** Centre-to-centre distance along the arc. Station is 1.4 m wide. */
export const STATION_PITCH = 1.65;
/** Smallest arc radius, so a single station still sits on a curve. */
export const MIN_RADIUS = 3.4;
/** The arc never opens wider than this, more stations push the radius out. */
export const MAX_SPAN_DEG = 110;

export interface StationPlacement {
  position: Vec3;
  /** Rotation around +Y in radians. */
  rotationY: number;
}

export interface ArcLayout {
  radius: number;
  stations: StationPlacement[];
}

/** The wall with the windows: a much flatter arc than the desks in front of it. */
export interface RoomWall {
  /** Distance from the origin to the middle of the wall. */
  distance: number;
  radius: number;
  /** The arc's centre lies on the Z axis, behind the camera's side of the origin. */
  centreZ: number;
  /** Radians to each side. The ends stand beside the camera, never in the picture. */
  halfSpan: number;
}

export function roomWall(layout: ArcLayout): RoomWall {
  const distance = layout.radius + 2.05;
  const radius = distance * 2.4;
  return { distance, radius, centreZ: radius - distance, halfSpan: (60 * Math.PI) / 180 };
}

/** Point on the wall's arc as [x, z]. */
export function wallPoint({ radius, centreZ }: RoomWall, angle: number): [number, number] {
  return [radius * Math.sin(angle), centreZ - radius * Math.cos(angle)];
}

/**
 * Place `count` stations on an arc around the origin. Robots sit with their
 * backs to the centre and face outward to their monitors, so a camera behind
 * the centre looks over their shoulders like in a real control room.
 */
export function arcLayout(count: number): ArcLayout {
  const n = Math.max(0, Math.floor(count));
  const maxSpan = (MAX_SPAN_DEG * Math.PI) / 180;
  const radius = Math.max(MIN_RADIUS, (Math.max(n - 1, 0) * STATION_PITCH) / maxSpan);
  const step = STATION_PITCH / radius;

  const stations = Array.from({ length: n }, (_, i) => {
    const theta = (i - (n - 1) / 2) * step;
    return {
      // theta = 0 is straight ahead (-Z); positive theta swings to +X.
      position: [radius * Math.sin(theta), 0, -radius * Math.cos(theta)] as Vec3,
      // Local -Z must point radially outward: (sin θ, 0, -cos θ).
      rotationY: -theta,
    };
  });

  return { radius, stations };
}

/** World-space corners of every station footprint. */
export function stationCorners(stations: StationPlacement[]): Vec3[] {
  const { min, max } = STATION_BOUNDS;
  const corners: Vec3[] = [];
  for (const { position, rotationY } of stations) {
    const c = Math.cos(rotationY);
    const s = Math.sin(rotationY);
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          // Rotation about +Y: x' = x cos + z sin, z' = -x sin + z cos
          corners.push([
            position[0] + x * c + z * s,
            position[1] + y,
            position[2] - x * s + z * c,
          ]);
        }
      }
    }
  }
  return corners;
}

export interface CameraFit {
  position: Vec3;
  target: Vec3;
}

/**
 * Place a perspective camera so every point is inside the frame.
 *
 * The camera looks at the centre of the points from a fixed direction
 * (behind the arc, `elevationDeg` above the floor). The distance is solved
 * exactly per point for both the vertical and the horizontal field of view,
 * so a phone in portrait gets pulled back instead of cropping the sides.
 */
export function fitCamera(
  points: Vec3[],
  aspect: number,
  vfovDeg: number,
  elevationDeg = 34,
  margin = 1.08,
): CameraFit {
  if (points.length === 0) {
    return { position: [0, 2, 4], target: [0, 0.7, 0] };
  }

  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[k]);
      hi[k] = Math.max(hi[k], p[k]);
    }
  }
  const target: Vec3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];

  // Unit vector from target to camera: behind the arc (+Z) and raised.
  const el = (elevationDeg * Math.PI) / 180;
  const back: Vec3 = [0, Math.sin(el), Math.cos(el)];
  // Camera basis: right = +X, up = back × right
  const right: Vec3 = [1, 0, 0];
  const up: Vec3 = [
    back[1] * right[2] - back[2] * right[1],
    back[2] * right[0] - back[0] * right[2],
    back[0] * right[1] - back[1] * right[0],
  ];

  const tanV = Math.tan(((vfovDeg * Math.PI) / 180) / 2);
  const tanH = tanV * Math.max(aspect, 0.1);

  let distance = 0;
  for (const p of points) {
    const d: Vec3 = [p[0] - target[0], p[1] - target[1], p[2] - target[2]];
    const x = d[0] * right[0] + d[1] * right[1] + d[2] * right[2];
    const y = d[0] * up[0] + d[1] * up[1] + d[2] * up[2];
    const toward = d[0] * back[0] + d[1] * back[1] + d[2] * back[2];
    // Point depth in front of the camera is (distance - toward).
    distance = Math.max(
      distance,
      toward + Math.abs(x) / tanH,
      toward + Math.abs(y) / tanV,
    );
  }
  distance *= margin;

  return {
    position: [
      target[0] + back[0] * distance,
      target[1] + back[1] * distance,
      target[2] + back[2] * distance,
    ],
    target,
  };
}

/** Part of the canvas that no HUD element covers, in CSS pixels. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FramedCamera extends CameraFit {
  /** For PerspectiveCamera.setViewOffset: moves the target to the frame centre. */
  offset: [number, number];
}

/** Widest horizontal view. More than this bends the room on a phone on its side. */
const MAX_HORIZONTAL_FOV = 66;

/** Vertical field of view in degrees for a canvas of this shape. */
export function fieldOfView(aspect: number): number {
  const half = Math.tan((MAX_HORIZONTAL_FOV * Math.PI) / 360) / Math.max(aspect, 0.1);
  return Math.min(40, (Math.atan(half) * 360) / Math.PI);
}

/** Below this a frame is treated as larger, so the camera never flies off. */
const MIN_FRAME = 120;

/**
 * Like fitCamera, but for a canvas that is partly covered. The points end up
 * inside `frame` while the scene still fills the whole canvas behind the HUD.
 */
export function frameCamera(
  points: Vec3[],
  canvas: { width: number; height: number },
  frame: Frame,
  vfovDeg: number,
  elevationDeg?: number,
  margin?: number,
): FramedCamera {
  const width = Math.max(frame.width, MIN_FRAME);
  const height = Math.max(frame.height, MIN_FRAME);
  // The frame only gets its share of the field of view.
  const tanV = Math.tan((vfovDeg * Math.PI) / 360) * (height / Math.max(canvas.height, 1));
  const frameFov = (Math.atan(tanV) * 360) / Math.PI;
  return {
    ...fitCamera(points, width / height, frameFov, elevationDeg, margin),
    offset: [
      canvas.width / 2 - (frame.x + frame.width / 2),
      canvas.height / 2 - (frame.y + frame.height / 2),
    ],
  };
}
