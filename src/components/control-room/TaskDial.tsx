"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, CanvasTexture, Vector3, type Group, type Mesh, type MeshBasicMaterial } from "three";
import { useMediaQuery } from "@/src/hooks/useMediaQuery";
import type { DialPlace } from "@/src/lib/floorTraces";
import type { DialMark } from "@/src/lib/taskDial";

const SIZE = 512;

/** 24 hours around, midnight at the far side, with a light for every run ahead. */
function drawDial(marks: DialMark[], now: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext("2d")!;
  const r = SIZE / 2;
  c.translate(r, r);
  c.fillStyle = "#04121b";
  c.beginPath();
  c.arc(0, 0, r * 0.83, 0, 2 * Math.PI);
  c.fill();
  const spoke = (turn: number, from: number, to: number, width: number, color: string) => {
    c.save();
    c.rotate(turn * 2 * Math.PI);
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(0, -r * from);
    c.lineTo(0, -r * to);
    c.stroke();
    c.restore();
  };
  // The time still to wait for the next run
  const next = marks.find((mark) => mark.next);
  if (next) {
    const from = now * 2 * Math.PI - Math.PI / 2;
    c.strokeStyle = "#0b4a5c";
    c.lineWidth = r * 0.075;
    c.beginPath();
    c.arc(0, 0, r * 0.7, from, from + (((next.turn - now + 1) % 1) || 1) * 2 * Math.PI);
    c.stroke();
  }
  c.strokeStyle = "#1d7d92";
  c.lineWidth = 3;
  c.beginPath();
  c.arc(0, 0, r * 0.83, 0, 2 * Math.PI);
  c.stroke();
  for (let hour = 0; hour < 24; hour++) {
    spoke(hour / 24, 0.83, hour % 6 ? 0.79 : 0.74, hour % 6 ? 3 : 7, hour % 6 ? "#1d6e82" : "#46c4d8");
  }
  for (const { turn, often, next: isNext, failed } of marks) {
    const color = failed ? "#ff5a66" : isNext ? "#eaffff" : often ? "#1c8297" : "#35e6ff";
    c.shadowColor = color;
    c.shadowBlur = often && !isNext ? 0 : 18;
    spoke(turn, isNext ? 0.62 : 0.66, isNext ? 0.79 : often ? 0.71 : 0.76, isNext ? 13 : often ? 4 : 10, color);
  }
  c.shadowBlur = 14;
  c.shadowColor = "#ffb648";
  spoke(now, 0.5, 0.84, 5, "#ffb648");
  const map = new CanvasTexture(canvas);
  map.anisotropy = 8;
  return map;
}

/** Broken outer ring that slowly turns. */
function drawRim() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext("2d")!;
  c.translate(SIZE / 2, SIZE / 2);
  c.strokeStyle = "#2fb7cd";
  for (const [from, to, width] of [[0, 1.7, 7], [2.1, 2.6, 13], [3.0, 4.9, 7], [5.2, 5.5, 13]]) {
    c.lineWidth = width;
    c.beginPath();
    c.arc(0, 0, SIZE * 0.46, from, to);
    c.stroke();
  }
  return new CanvasTexture(canvas);
}

interface TaskDialProps {
  place: DialPlace;
  marks: DialMark[];
  /** Time of day as a share of 24 hours. */
  now: number;
  online: boolean;
  /** Tells where the dial is on screen, for the button that lies on top of it. */
  onMove: (x: number, y: number, radius: number) => void;
}

export default function TaskDial({ place, marks, now, online, onMove }: TaskDialProps) {
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const face = useMemo(() => drawDial(marks, now), [marks, now]);
  const rim = useMemo(() => drawRim(), []);
  useEffect(() => () => face.dispose(), [face]);
  useEffect(() => () => rim.dispose(), [rim]);
  const group = useRef<Group>(null);
  const turning = useRef<Mesh>(null);
  const light = useRef<MeshBasicMaterial>(null);
  const point = useMemo(() => new Vector3(), []);

  useFrame(({ clock, camera, size }) => {
    if (!group.current) return;
    if (!still && turning.current) turning.current.rotation.z = -clock.elapsedTime * 0.12;
    if (!still && light.current) light.current.opacity = 0.86 + 0.14 * Math.sin(clock.elapsedTime * 1.3);
    point.set(place.x, 0, place.z).project(camera);
    const x = ((point.x + 1) * size.width) / 2;
    const y = ((1 - point.y) * size.height) / 2;
    point.set(place.x + place.radius, 0, place.z).project(camera);
    onMove(x, y, Math.abs(((point.x + 1) * size.width) / 2 - x));
  });

  const tint = online ? "#ffffff" : "#ff6b74";
  return (
    <group ref={group} position={[place.x, 0.005, place.z]} rotation={[-Math.PI / 2, 0, 0]} scale={place.radius}>
      <mesh raycast={() => null}>
        <planeGeometry args={[2, 2]} />
        <meshBasicMaterial ref={light} color={tint} map={face} transparent blending={AdditiveBlending} depthWrite={false} toneMapped={false} fog={false} />
      </mesh>
      <mesh ref={turning} raycast={() => null} position={[0, 0, 0.004]}>
        <planeGeometry args={[2, 2]} />
        <meshBasicMaterial color={tint} map={rim} transparent opacity={0.8} blending={AdditiveBlending} depthWrite={false} toneMapped={false} fog={false} />
      </mesh>
    </group>
  );
}
