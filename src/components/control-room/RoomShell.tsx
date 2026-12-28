"use client";

import { useEffect, useMemo } from "react";
import { BackSide, CanvasTexture, SRGBColorSpace } from "three";
import type { ArcLayout } from "@/src/lib/stationLayout";

// One baked floor map per layout, no lights or render loop for the markings.
function floorMap(layout: ArcLayout, wall: number, extent: number) {
  const canvas = document.createElement("canvas");
  const size = layout.stations.length > 7 ? 2048 : 1024;
  canvas.width = canvas.height = size;
  const c = canvas.getContext("2d")!;
  c.translate(size / 2, size / 2);
  c.scale(size / (2 * extent), size / (2 * extent));
  const r = layout.radius;
  c.fillStyle = "#182331";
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
  // Fade out past the wall, so no square edge shows from a steep camera.
  const fade = c.createRadialGradient(0, 0, wall, 0, 0, extent);
  fade.addColorStop(0, "#0000");
  fade.addColorStop(1, "#000");
  c.globalCompositeOperation = "destination-out";
  c.fillStyle = fade;
  c.fillRect(-extent, -extent, 2 * extent, 2 * extent);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}

export default function RoomShell({ layout }: { layout: ArcLayout }) {
  const radius = layout.radius + 2.05;
  const width = radius + 1;
  const map = useMemo(() => floorMap(layout, radius, width), [layout, radius, width]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <group>
      <mesh position={[0, -0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2 * width, 2 * width]} />
        <meshStandardMaterial map={map} roughness={0.91} transparent />
      </mesh>
      <mesh position={[0, 0.32, 0]}>
        <cylinderGeometry args={[radius, radius, 0.64, 24, 1, true, Math.PI / 2, Math.PI]} />
        <meshStandardMaterial side={BackSide} color="#1a2431" roughness={0.82} flatShading />
      </mesh>
      <mesh position={[0, 0.64, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[radius - 0.045, radius + 0.065, 24, 1, 0, Math.PI]} />
        <meshStandardMaterial color="#314152" />
      </mesh>
      {Array.from({ length: 11 }, (_, i) => {
        const angle = (i - 5) * Math.PI / 12;
        const d = radius - 0.085;
        return (
          <group key={i} position={[d * Math.sin(angle), 0.32, -d * Math.cos(angle)]}
            rotation={[0, -angle, 0]}>
            <mesh>
              <boxGeometry args={[0.42, 0.61, 0.145]} />
              <meshStandardMaterial color="#202b38" metalness={0.3} roughness={0.6} />
            </mesh>
            <mesh position={[0, 0.091, 0.075]}>
              <boxGeometry args={[0.24, 0.019, 0.006]} />
              <meshBasicMaterial color="#85ccd7" toneMapped={false} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
