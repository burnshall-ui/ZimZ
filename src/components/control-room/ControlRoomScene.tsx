"use client";

import { Suspense, useEffect, useMemo, useRef, type RefObject } from "react";
import { Canvas, useThree, useFrame } from "@react-three/fiber";
import { PMREMGenerator, Vector3, type PerspectiveCamera } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import RoomShell from "./RoomShell";
import { OperatorStation } from "@/src/components/OperatorStation";
import {
  arcLayout,
  fitCamera,
  stationCorners,
  type ArcLayout,
  type Vec3,
} from "@/src/lib/stationLayout";
import type { Agent } from "@/src/types/agent";

// ──────────────────────────────────────────────
// Environment map
// Metal parts of the operator (Titanium, Copper) reflect their surroundings.
// Without an environment they render close to black in three.js.
// ──────────────────────────────────────────────

function StudioEnvironment() {
  const gl = useThree((state) => state.gl);

  const envMap = useMemo(() => {
    const pmrem = new PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const texture = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    return texture;
  }, [gl]);

  useEffect(() => () => envMap.dispose(), [envMap]);

  // Attached declaratively, like <color attach="background">. The intensity
  // is set on the Canvas scene props.
  return <primitive object={envMap} attach="environment" />;
}

// ──────────────────────────────────────────────
// Camera + fog that keep every station in frame for the current aspect ratio
// ──────────────────────────────────────────────

const BACKGROUND = "#070d16";

/** Steeper view on tall screens, so the flat arc fills more of the frame. */
function elevationFor(aspect: number): number {
  if (aspect < 1) return 58;
  if (aspect < 1.4) return 44;
  return 34;
}

function CameraRig({ points }: { points: Vec3[] }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const width = useThree((state) => state.size.width);
  const height = useThree((state) => state.size.height);
  const aspect = width && height ? width / height : 16 / 9;

  const fit = useMemo(
    () => fitCamera(points, aspect, camera.fov, elevationFor(aspect)),
    [points, aspect, camera.fov],
  );

  useEffect(() => {
    camera.position.set(...fit.position);
    camera.lookAt(...fit.target);
    camera.updateProjectionMatrix();
  }, [camera, fit]);

  // Fog follows the camera distance, so the floor fades into the background
  // instead of ending in a visible edge, whatever the agent count.
  const distance = Math.hypot(
    fit.position[0] - fit.target[0],
    fit.position[1] - fit.target[1],
    fit.position[2] - fit.target[2],
  );
  return <fog attach="fog" args={[BACKGROUND, distance * 0.95, distance * 2.1]} />;
}

// ──────────────────────────────────────────────
// Floor: dark plate plus a thin cyan arc behind the chairs
// ──────────────────────────────────────────────

/** Ring sits just behind the chairs and spans the stations plus a little. */
function ringGeometry(layout: ArcLayout) {
  const radius = layout.radius - 0.75;
  const first = layout.stations[0]?.rotationY ?? 0;
  // rotationY = -theta, so the stations cover theta in [-first, first].
  // Capped below 90°: ends closer to the camera would only push it back.
  const half = Math.min(Math.abs(first) + 0.3, 1.35);
  // Ring angles are measured in the floor plane: phi = PI/2 is straight ahead.
  return { radius, start: Math.PI / 2 - half, length: 2 * half };
}

function Floor({ layout }: { layout: ArcLayout }) {
  const ring = ringGeometry(layout);
  return (
    <group rotation={[-Math.PI / 2, 0, 0]}>
      <mesh position={[0, 0, -0.025]}>
        <circleGeometry args={[layout.radius + 30, 96]} />
        <meshStandardMaterial color="#0a111a" metalness={0.25} roughness={0.75} />
      </mesh>
      <mesh position={[0, 0, 0.006]}>
        <ringGeometry args={[ring.radius - 0.015, ring.radius + 0.015, 160, 1, ring.start, ring.length]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={0.7} />
      </mesh>
    </group>
  );
}

// ──────────────────────────────────────────────
// Scene
// ──────────────────────────────────────────────

function NameTagAnchor({ label }: { label: RefObject<HTMLSpanElement | null> }) {
  const point = useMemo(() => new Vector3(), []);
  const anchor = useRef<import("three").Group>(null);
  useFrame(({ camera, size }) => {
    if (!label.current || !anchor.current) return;
    anchor.current.getWorldPosition(point).project(camera);
    const x = Math.round((point.x + 1) * size.width / 2);
    const y = Math.round((1 - point.y) * size.height / 2);
    const css = "translate(" + x + "px," + y + "px) translate(-50%, -50%)";
    if (label.current.style.transform !== css) label.current.style.transform = css;
  });
  return <group ref={anchor} position={[0, 0.18, 0.45]} />;
}

interface ControlRoomSceneProps {
  agents: Agent[];
  selectedId: string | null;
  onSelect: (agentId: string) => void;
  onDeselect?: () => void;
}

export default function ControlRoomScene({ agents, selectedId, onSelect, onDeselect }: ControlRoomSceneProps) {
  // Layout only changes with the number of agents, not with their status.
  const label = useRef<HTMLSpanElement>(null);
  const selected = agents.find((a) => a.id === selectedId);
  const count = agents.length;
  const layout = useMemo(() => arcLayout(count), [count]);
  const points = useMemo(() => {
    // Frame the stations and both ends of the floor ring.
    const ring = ringGeometry(layout);
    const ends = [ring.start, ring.start + ring.length].map(
      (phi): Vec3 => [ring.radius * Math.cos(phi), 0, -ring.radius * Math.sin(phi)],
    );
    return [...stationCorners(layout.stations), ...ends];
  }, [layout]);

  return (
    <div className="relative h-full w-full">
      <Canvas
        dpr={[1, 1.5]}
        camera={{ fov: 40, near: 0.1, far: 80 }}
        scene={{ environmentIntensity: 0.55 }}
        onPointerMissed={() => onDeselect?.()}
        fallback={<p className="p-6 text-sm text-slate-400">The Control Room needs WebGL.</p>}
      >
        <color attach="background" args={[BACKGROUND]} />

        <StudioEnvironment />
        <directionalLight position={[2, 5, 4]} intensity={1.4} />
        <directionalLight position={[-4, 2, -3]} color="#77bcff" intensity={1.8} />
        <directionalLight position={[4, 2, -4]} color="#ffad6e" intensity={1.1} />

        <CameraRig points={points} />
        <Floor layout={layout} />
        <RoomShell layout={layout} />

        <Suspense fallback={null}>
          {agents.map((agent, index) => {
            const placement = layout.stations[index];
            if (!placement) return null;
            return (
              <group
                key={agent.id}
                position={placement.position}
                rotation={[0, placement.rotationY, 0]}
              >
                {selectedId === agent.id && <NameTagAnchor label={label} />}
                <OperatorStation agent={agent} selected={selectedId === agent.id} onSelect={onSelect} />
              </group>
            );
          })}
        </Suspense>
      </Canvas>
      {selected && (
        <span ref={label} aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 hidden max-w-36 truncate rounded-lg border border-slate-600 bg-slate-950/90 px-2 py-1 text-xs text-slate-100 sm:block">
          {selected.name}
        </span>
      )}
    </div>
  );
}
