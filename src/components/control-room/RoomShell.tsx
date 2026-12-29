"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useThree } from "@react-three/fiber";
import { CanvasTexture, Shape, ShapeGeometry, SRGBColorSpace, Vector2 } from "three";
import WindowFront from "@/src/components/control-room/WindowFront";
import { useMediaQuery } from "@/src/hooks/useMediaQuery";
import { dialPlace } from "@/src/lib/floorTraces";
import { roomWall, wallPoint, type ArcLayout, type RoomWall } from "@/src/lib/stationLayout";

const FLOOR = "#182331";

/** Lighter or darker than the floor by a hair, always the same for the same plate. */
function plateShade(i: number, band: number) {
  const shade = (((i * 37 + band * 53) * 29) % 101) / 101;
  return shade > 0.5 ? `rgb(120 165 200 / ${(shade - 0.5) * 0.11})` : `rgb(0 4 12 / ${(0.5 - shade) * 0.34})`;
}

// One baked floor map per layout, no lights or render loop for the markings.
function floorMap(layout: ArcLayout, extent: number, tall: boolean) {
  const canvas = document.createElement("canvas");
  const size = 2048;
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.translate(size / 2, size / 2);
  c.scale(size / (2 * extent), size / (2 * extent));
  const r = layout.radius;
  c.fillStyle = FLOOR;
  c.fillRect(-extent, -extent, 2 * extent, 2 * extent);
  const dial = dialPlace(layout, tall);
  /** Rings of plates around a centre, cut by joints. */
  const plates = (x: number, z: number, radii: number[], count: number) => {
    c.save();
    c.translate(x, z);
    const slice = (2 * Math.PI) / count;
    radii.slice(1).forEach((outer, band) => {
      for (let i = 0; i < count; i++) {
        c.fillStyle = plateShade(i, band);
        c.beginPath();
        c.arc(0, 0, outer, i * slice, (i + 1) * slice);
        c.arc(0, 0, radii[band], (i + 1) * slice, i * slice, true);
        c.fill();
        c.save();
        c.rotate(i * slice);
        c.fillStyle = "#101b27";
        c.fillRect(-0.005, -outer, 0.01, outer - radii[band]);
        c.restore();
      }
    });
    c.strokeStyle = "#0a121e";
    c.lineWidth = 0.011;
    for (const radius of radii) {
      c.beginPath();
      c.arc(0, 0, radius, 0, 2 * Math.PI);
      c.stroke();
    }
    c.restore();
  };

  // Around the desks everything follows their arc.
  const inner = r - 1.01;
  plates(0, 0, [inner, r - 0.49, r + 0.44, r + 1.34, r + 1.96], 32);
  const socket = dial.radius * 1.22;
  if (tall) {
    // Inside of it the dial is the centre, or two sets of circles would fight.
    // One ray per hour, like the dial itself.
    c.save();
    c.beginPath();
    c.arc(0, 0, inner, 0, 2 * Math.PI);
    c.clip();
    plates(dial.x, dial.z, [socket, 3 * inner], 24);
    c.restore();
  } else {
    plates(0, 0, [r - 2.9, r - 2.05, inner].filter((radius) => radius > 0), 32);
  }
  // A plain round plate for the dial to lie on
  c.fillStyle = "#121c29";
  c.strokeStyle = "#0a121e";
  c.lineWidth = 0.014;
  c.beginPath();
  c.arc(dial.x, dial.z, socket, 0, 2 * Math.PI);
  c.fill();
  c.stroke();
  // Marks along the cyan ring
  for (let i = 0; i < 32; i++) {
    c.save();
    c.rotate((i * Math.PI) / 16);
    c.fillStyle = "#517384";
    c.fillRect(-0.007, -r + 0.82, 0.014, 0.075);
    c.restore();
  }
  layout.stations.forEach(({ rotationY }, i) => {
    c.save();
    c.rotate(-rotationY);
    // A soft contact shadow follows the station footprint.
    c.shadowColor = "#000000b0";
    c.shadowBlur = (size / (2 * extent)) * 0.1;
    c.fillStyle = "#0a1018";
    c.fillRect(-0.7, -r - 1.139, 1.4, 1.59);
    c.shadowBlur = 0;
    c.translate(0, -r + 0.608);
    c.scale(0.001, 0.001);
    c.fillStyle = "#88acba";
    c.font = "600 137px monospace";
    c.textAlign = "center";
    c.textBaseline = "middle";
    // At the corner of the platform, the middle belongs to the light trace.
    c.fillText(String(i + 1).padStart(2, "0"), -560, 0);
    c.restore();
  });
  // The markings fade into the plain floor. Its colour reaches the edge of the
  // map, which the texture repeats outwards.
  const fade = c.createRadialGradient(0, 0, r + 1.3, 0, 0, extent * 0.98);
  fade.addColorStop(0, FLOOR + "00");
  fade.addColorStop(1, FLOOR);
  c.fillStyle = fade;
  c.fillRect(-extent, -extent, 2 * extent, 2 * extent);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}

/** One opaque surface from the wall to behind the camera, nothing lies under it. */
function floorGeometry(wall: RoomWall, extent: number) {
  const outline = Array.from({ length: 49 }, (_, i) => {
    const [x, z] = wallPoint(wall, (i / 24 - 1) * wall.halfSpan);
    return new Vector2(x, -z);
  });
  const [side] = outline.slice(-1);
  const floor = new ShapeGeometry(
    new Shape([...outline, new Vector2(side.x, -60), new Vector2(-side.x, -60)]),
  );
  const at = floor.getAttribute("position");
  const uv = floor.getAttribute("uv");
  for (let i = 0; i < at.count; i++) {
    uv.setXY(i, at.getX(i) / (2 * extent) + 0.5, at.getY(i) / (2 * extent) + 0.5);
  }
  return floor;
}

interface FloorProps {
  layout: ArcLayout;
  extent: number;
  geometry: ShapeGeometry;
  /** The markings follow the dial, which lies elsewhere on a wide screen. */
  tall: boolean;
  visible: boolean;
}

function Floor({ layout, extent, geometry, tall, visible }: FloorProps) {
  const gl = useThree((state) => state.gl);
  const map = useMemo(() => floorMap(layout, extent, tall), [layout, extent, tall]);
  useEffect(() => {
    // Also while hidden, so turning the phone does not have to wait for it.
    gl.initTexture(map);
    return () => map.dispose();
  }, [gl, map]);
  return (
    <mesh geometry={geometry} rotation={[-Math.PI / 2, 0, 0]} visible={visible}>
      <meshStandardMaterial map={map} roughness={0.91} />
    </mesh>
  );
}

/** Upright and square screens see much more of the wall than a phone on its side. */
const GLASS_TOP = { slim: 6.6, tall: 5, desktop: 3.7, flat: 2.45 };

interface RoomShellProps {
  layout: ArcLayout;
  background: string;
  online: boolean;
}

export default function RoomShell({ layout, background, online }: RoomShellProps) {
  const tall = useThree((state) => state.size.width < state.size.height);
  // The whole screen of a phone, without browser bars: there is room for more sky.
  const slim = useThree((state) => state.size.height > 1.95 * state.size.width);
  const flat = useThree((state) => state.size.width > 2 * state.size.height);
  // A phone gets the windows for both ways of holding it. The second set follows
  // once the first one shows, so turning the phone never opens an empty view.
  const turnable = useMediaQuery("(pointer: coarse)");
  const [settled, setSettled] = useState(false);
  const settle = useCallback(() => setSettled(true), []);
  const { wall, extent, floor } = useMemo(() => {
    const wall = roomWall(layout);
    const extent = layout.radius + 2.4;
    return { wall, extent, floor: floorGeometry(wall, extent) };
  }, [layout]);
  useEffect(() => () => floor.dispose(), [floor]);
  return (
    <group>
      {[true, false].map(
        (upright) =>
          (upright === tall || (turnable && settled)) && (
            <Floor
              key={upright ? "tall" : "wide"}
              layout={layout}
              extent={extent}
              geometry={floor}
              tall={upright}
              visible={upright === tall}
            />
          ),
      )}
      {[true, false].map(
        (upright) =>
          (upright === tall || (turnable && settled)) && (
            <WindowFront
              key={upright ? "tall" : "wide"}
              wall={wall}
              background={background}
              tall={upright}
              glassTop={upright ? (slim ? GLASS_TOP.slim : GLASS_TOP.tall) : flat || tall ? GLASS_TOP.flat : GLASS_TOP.desktop}
              visible={upright === tall}
              online={online}
              onReady={settle}
            />
          ),
      )}
    </group>
  );
}
