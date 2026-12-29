// ──────────────────────────────────────────────
// The ZIMZ inlay in the floor and the traces that connect every desk to it.
// Plain geometry, free of three.js, so it can be unit-tested.
//
// Everything is laid out in polar coordinates around the origin, like the desks
// themselves: `angle` 0 is straight ahead (-Z), positive swings to +X.
// ──────────────────────────────────────────────

import { stationCorners, type ArcLayout } from "@/src/lib/stationLayout";

/** The cyan arc behind the chairs runs this far inside the desks. */
export const RING_INSET = 0.75;

export interface LogoPlace {
  /** Grows with the room, so the name stays readable in larger ones. */
  scale: number;
  inner: number;
  outer: number;
  halfAngle: number;
}

/** The name is bent along the arc, right in front of the cyan ring. */
export function logoPlace({ radius }: ArcLayout): LogoPlace {
  const scale = radius / 3.4;
  const outer = radius - RING_INSET - 0.34 * scale;
  const inner = outer - 0.5 * scale;
  return { scale, inner, outer, halfAngle: (1.05 * scale) / ((inner + outer) / 2) };
}

/** Point as [radius, angle]. */
export type Polar = [number, number];

/** Distance between two neighbouring traces. */
const LANE = 0.055;
/** Cut corners, like on a circuit board. */
const CUT = 0.08;

/**
 * One trace per desk, from the logo to the platform's front edge. The traces
 * leave below the name, run around its ends and fan out to the desks. They are
 * nested so that no two of them cross.
 */
export function floorTraces(layout: ArcLayout): Polar[][] {
  const { scale, inner, outer, halfAngle } = logoPlace(layout);
  const lane = LANE * scale;
  const cut = CUT * scale;
  const end = layout.radius - 0.46;
  const angles = layout.stations.map((station) => -station.rotationY);

  return angles.map((angle) => {
    if (Math.abs(angle) < 1e-6) return [[outer + 0.06 * scale, 0], [end, 0]];
    const side = Math.sign(angle);
    const target = Math.abs(angle);
    const group = angles.filter((a) => Math.sign(a) === side && Math.abs(a) > 1e-6).map(Math.abs).sort((a, b) => a - b);
    const rank = group.indexOf(target);
    const low = inner - 0.1 * scale - rank * lane;
    const around = halfAngle + (0.1 * scale + rank * lane) / outer;
    const back = target < around;
    // Whoever leaves the bundle first runs on its outer edge.
    const high = outer + 0.1 * scale + (back ? rank : group.length - 1 - rank) * lane;
    const turn = back ? -1 : 1;

    const path: Polar[] = [];
    const arc = (r: number, from: number, to: number) => {
      const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 0.04));
      for (let i = 0; i <= steps; i++) path.push([r, side * (from + ((to - from) * i) / steps)]);
    };
    arc(low, 0.05 / low, around - cut / low);
    path.push([low + cut, side * around]);
    // Too close to its desk for a detour along the top: go there directly.
    if (Math.abs(target - around) * high < 2.2 * cut) {
      path.push([high, side * around], [high + cut, side * target]);
    } else {
      path.push([high - cut, side * around]);
      arc(high, around + (turn * cut) / high, target - (turn * cut) / high);
      path.push([high + cut, side * target]);
    }
    path.push([end, side * target]);
    return path;
  });
}

export interface TraceMesh {
  positions: number[];
  /** Per corner: metres along the trace, -1…1 across, metres left to its end, desk index. */
  coords: number[];
  indices: number[];
}

/** Flat ribbons on the floor, all traces in one mesh. */
export function traceMesh(traces: Polar[][], width: number): TraceMesh {
  const mesh: TraceMesh = { positions: [], coords: [], indices: [] };
  traces.forEach((trace, desk) => {
    const points = trace.map(([r, a]) => [r * Math.sin(a), -r * Math.cos(a)]);
    const along = [0];
    for (let i = 1; i < points.length; i++) {
      along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    }
    const length = along[along.length - 1];
    points.forEach(([x, z], i) => {
      const [ax, az] = points[Math.max(i - 1, 0)];
      const [bx, bz] = points[Math.min(i + 1, points.length - 1)];
      const step = Math.hypot(bx - ax, bz - az);
      const nx = -(bz - az) / step;
      const nz = (bx - ax) / step;
      const first = mesh.positions.length / 3;
      for (const across of [-1, 1]) {
        mesh.positions.push(x + (nx * across * width) / 2, 0, z + (nz * across * width) / 2);
        mesh.coords.push(along[i], across, length - along[i], desk);
      }
      if (i > 0) mesh.indices.push(first - 2, first - 1, first, first - 1, first + 1, first);
    });
  });
  return mesh;
}

export interface DialPlace {
  x: number;
  z: number;
  radius: number;
}

/**
 * Where the task dial lies on the floor: in front of the name on an upright
 * screen, beside the last desk on a wide one, where it never covers the view.
 */
export function dialPlace(layout: ArcLayout, tall: boolean): DialPlace {
  const { scale, inner } = logoPlace(layout);
  if (tall || layout.stations.length === 0) {
    const radius = 0.66 * scale;
    return { x: 0, z: -(inner - 0.34 * scale - radius), radius };
  }
  const radius = 0.72 * scale;
  const last = layout.stations[layout.stations.length - 1];
  const edge = Math.max(...stationCorners([last]).map(([x]) => x));
  return { x: edge + radius + 0.22 * scale, z: last.position[2] + 0.15, radius };
}
