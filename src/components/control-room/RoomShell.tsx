"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useThree } from "@react-three/fiber";
import { CanvasTexture, Shape, ShapeGeometry, SRGBColorSpace, Vector2 } from "three";
import WindowFront from "@/src/components/control-room/WindowFront";
import { useMediaQuery } from "@/src/hooks/useMediaQuery";
import { roomWall, wallPoint, type ArcLayout, type RoomWall } from "@/src/lib/stationLayout";

const FLOOR = "#182331";

// One baked floor map per layout, no lights or render loop for the markings.
function floorMap(layout: ArcLayout, extent: number) {
  const canvas = document.createElement("canvas");
  const size = layout.stations.length > 7 ? 2048 : 1024;
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.translate(size / 2, size / 2);
  c.scale(size / (2 * extent), size / (2 * extent));
  const r = layout.radius;
  c.fillStyle = FLOOR;
  c.fillRect(-extent, -extent, 2 * extent, 2 * extent);
  c.lineWidth = 0.011;
  c.strokeStyle = "#0a121e";
  for (const radius of [r - 1.01, r - 0.49, r + 0.44, r + 1.34, r + 1.96]) {
    c.beginPath();
    c.arc(0, 0, radius, 0, Math.PI * 2);
    c.stroke();
  }
  for (let i = 0; i < 32; i++) {
    c.save();
    c.rotate(i * Math.PI / 16);
    c.fillStyle = "#101b27";
    c.fillRect(-0.005, -r - 2.2, 0.01, 3.2);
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
    c.fillText(String(i + 1).padStart(2, "0"), 0, 0);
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

interface RoomShellProps {
  layout: ArcLayout;
  background: string;
}

export default function RoomShell({ layout, background }: RoomShellProps) {
  const tall = useThree((state) => state.size.width < state.size.height);
  // A phone gets the windows for both ways of holding it. The second set follows
  // once the first one shows, so turning the phone never opens an empty view.
  const turnable = useMediaQuery("(pointer: coarse)");
  const [settled, setSettled] = useState(false);
  const settle = useCallback(() => setSettled(true), []);
  const { wall, map, floor } = useMemo(() => {
    const wall = roomWall(layout);
    const extent = layout.radius + 2.4;
    return { wall, map: floorMap(layout, extent), floor: floorGeometry(wall, extent) };
  }, [layout]);
  useEffect(
    () => () => {
      map.dispose();
      floor.dispose();
    },
    [map, floor],
  );
  return (
    <group>
      <mesh geometry={floor} rotation={[-Math.PI / 2, 0, 0]}>
        <meshStandardMaterial map={map} roughness={0.91} />
      </mesh>
      {[true, false].map(
        (upright) =>
          (upright === tall || (turnable && settled)) && (
            <WindowFront
              key={upright ? "tall" : "wide"}
              wall={wall}
              background={background}
              tall={upright}
              visible={upright === tall}
              onReady={settle}
            />
          ),
      )}
    </group>
  );
}
