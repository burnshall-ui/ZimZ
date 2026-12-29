"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef } from "react";
import { Canvas, useThree, useFrame } from "@react-three/fiber";
import { Fog, PMREMGenerator, Vector3, type PerspectiveCamera } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import FloorLogo from "./FloorLogo";
import FloorRing from "./FloorRing";
import RoomShell from "./RoomShell";
import TaskDial from "./TaskDial";
import { OperatorStation } from "@/src/components/OperatorStation";
import {
  arcLayout,
  frameCamera,
  fieldOfView,
  roomWall,
  stationCorners,
  type ArcLayout,
  type Frame,
  type Vec3,
} from "@/src/lib/stationLayout";
import { dialPlace, RING_INSET } from "@/src/lib/floorTraces";
import { glideStep, restAt, type Glide } from "@/src/lib/glide";
import type { DialMark } from "@/src/lib/taskDial";
import type { Partner } from "@/src/lib/teamwork";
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
// Camera + fog: the whole room, or a closer shot of the selected station
// ──────────────────────────────────────────────

const BACKGROUND = "#070d16";

/** Flat enough to look out of the windows, a bit steeper on square screens. */
function elevationFor(aspect: number): number {
  return aspect >= 1 && aspect < 1.4 ? 40 : 34;
}

/** Part of the windows shown above the robots, in metres: most of them upright, all on a wide screen. */
const TALL_VIEW = 3.6;
const WIDE_VIEW = 2.3;

/** Matches the 1.2 s the operator needs to turn around. */
const GLIDE_SECONDS = 0.5;

/** After a phone was turned, sizes keep settling for this long. */
const TURN_SECONDS = 0.5;

/** Lower and closer than the overview, so the operator looks at you. */
const FOCUS_ELEVATION = 20;

interface CameraRigProps {
  overview: Vec3[];
  /** What has to be in the picture besides the desks, by the shape of the screen. */
  extras: { tall: Vec3[]; wide: Vec3[] };
  /** Corners of the selected station, or null for the whole room. */
  focus: Vec3[] | null;
  frame: Frame;
}

function CameraRig({ overview, extras, focus, frame }: CameraRigProps) {
  const width = useThree((state) => state.size.width);
  const height = useThree((state) => state.size.height);
  const fov = fieldOfView(width / Math.max(height, 1));

  const goal = useMemo(() => {
    const canvas = { width, height };
    const shot = focus
      ? frameCamera(focus, canvas, frame, fov, FOCUS_ELEVATION, 1.12)
      : frameCamera(
          [...overview, ...(width < height ? extras.tall : extras.wide)],
          canvas,
          frame,
          fov,
          elevationFor(frame.width / Math.max(frame.height, 1)),
        );
    return [...shot.position, ...shot.target, ...shot.offset];
  }, [overview, extras, focus, frame, fov, width, height]);

  // Current shot: position, target, view offset. The first frame, reduced motion
  // and a turned phone jump, everything else glides.
  const shot = useRef<Glide | null>(null);
  const lastGoal = useRef<number[] | null>(null);
  const turn = useRef({ upright: height > width, left: 0 });

  useFrame(({ camera, scene, size }, dt) => {
    // The old shot makes no sense on the new shape: gliding there would keep the
    // picture moving long after the phone has come to rest.
    const upright = height > width;
    if (turn.current.upright !== upright) turn.current = { upright, left: TURN_SECONDS };
    const turned = turn.current.left > 0;
    turn.current.left -= Math.min(dt, 0.08);

    if (lastGoal.current === goal) return;
    const jump =
      !shot.current || turned || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let glide =
      jump || !shot.current
        ? restAt(goal)
        : glideStep(shot.current, goal, Math.min(dt, 0.08), GLIDE_SECONDS);
    const settled = glide.value.every(
      (value, i) =>
        Math.abs(value - goal[i]) < (i < 6 ? 0.0005 : 0.25) &&
        Math.abs(glide.velocity[i]) < (i < 6 ? 0.005 : 2),
    );
    if (settled) {
      glide = restAt(goal);
      lastGoal.current = goal;
    }
    shot.current = glide;
    const next = glide.value;

    const [px, py, pz, tx, ty, tz, ox, oy] = next;
    const view = camera as PerspectiveCamera;
    view.fov = fov;
    view.position.set(px, py, pz);
    view.lookAt(tx, ty, tz);
    view.setViewOffset(size.width, size.height, ox, oy, size.width, size.height);
    view.updateMatrixWorld();

    // Fog follows the camera distance, so the floor fades into the background
    // instead of ending in a visible edge, whatever the agent count.
    const distance = Math.hypot(px - tx, py - ty, pz - tz);
    if (scene.fog instanceof Fog) {
      scene.fog.near = distance * 0.95;
      scene.fog.far = distance * 2.1;
    }
  });

  return <fog attach="fog" args={[BACKGROUND, 5, 12]} />;
}

// ──────────────────────────────────────────────
// Arc on the floor behind the chairs, see FloorRing
// ──────────────────────────────────────────────

/** Ring sits just behind the chairs and spans the stations plus a little. */
function ringGeometry(layout: ArcLayout) {
  const radius = layout.radius - RING_INSET;
  const first = layout.stations[0]?.rotationY ?? 0;
  // rotationY = -theta, so the stations cover theta in [-first, first].
  // Capped below 90°: ends closer to the camera would only push it back.
  const half = Math.min(Math.abs(first) + 0.3, 1.35);
  return { radius, half };
}

// ──────────────────────────────────────────────
// Scene
// ──────────────────────────────────────────────

/** Reports where the name tag belongs on screen, the owner of the tag moves it. */
function NameTagAnchor({ onMove }: { onMove: (transform: string) => void }) {
  const point = useMemo(() => new Vector3(), []);
  const anchor = useRef<import("three").Group>(null);
  useFrame(({ camera, size }) => {
    if (!anchor.current) return;
    anchor.current.getWorldPosition(point).project(camera);
    const x = Math.round((point.x + 1) * size.width / 2);
    const y = Math.round((1 - point.y) * size.height / 2);
    onMove("translate(" + x + "px," + y + "px) translate(-50%, -50%)");
  });
  return <group ref={anchor} position={[0, 0.18, 0.45]} />;
}

/** Picks the dial's place by the shape of the screen, which only the canvas knows. */
function Dial({ layout, ...dial }: { layout: ArcLayout } & Omit<Parameters<typeof TaskDial>[0], "place">) {
  const tall = useThree((state) => state.size.width < state.size.height);
  const place = useMemo(() => dialPlace(layout, tall), [layout, tall]);
  return <TaskDial place={place} {...dial} />;
}

interface ControlRoomSceneProps {
  agents: Agent[];
  partners: Map<string, Partner | null>;
  selectedId: string | null;
  /** Part of the canvas that stays free of HUD elements. */
  frame: Frame;
  /** Connected to the Gateway. */
  online: boolean;
  dial: { marks: DialMark[]; now: number };
  onDialMove: (x: number, y: number, radius: number) => void;
  /** Something else covers the room, so it need not move. */
  paused?: boolean;
  onSelect: (agentId: string) => void;
  onDeselect?: () => void;
}

export default function ControlRoomScene({ agents, partners, selectedId, frame, online, dial, onDialMove, paused, onSelect, onDeselect }: ControlRoomSceneProps) {
  // Layout only changes with the number of agents, not with their status.
  const label = useRef<HTMLSpanElement>(null);
  const moveLabel = useCallback((transform: string) => {
    const tag = label.current;
    if (tag && tag.style.transform !== transform) tag.style.transform = transform;
  }, []);
  const selected = agents.find((a) => a.id === selectedId);
  const count = agents.length;
  const layout = useMemo(() => arcLayout(count), [count]);
  const points = useMemo(() => {
    // Frame the stations and both ends of the floor ring.
    const ring = ringGeometry(layout);
    const ends = [-ring.half, ring.half].map(
      (angle): Vec3 => [ring.radius * Math.sin(angle), 0, -ring.radius * Math.cos(angle)],
    );
    return [...stationCorners(layout.stations), ...ends];
  }, [layout]);

  const extras = useMemo(() => {
    const { distance } = roomWall(layout);
    // The dial lies on one side only, its mirror image keeps the room in the middle.
    const { x, z, radius } = dialPlace(layout, false);
    const dialEnds = [-1, 1].map((side): Vec3 => [side * (x + radius), 0, z + radius]);
    return {
      tall: [[0, TALL_VIEW, -distance] as Vec3],
      wide: [[0, WIDE_VIEW, -distance] as Vec3, ...dialEnds],
    };
  }, [layout]);
  const ring = useMemo(() => ringGeometry(layout), [layout]);

  const selectedIndex = agents.findIndex((a) => a.id === selectedId);
  const focus = useMemo(() => {
    const station = layout.stations[selectedIndex];
    return station ? stationCorners([station]) : null;
  }, [layout, selectedIndex]);

  return (
    <div className="relative h-full w-full">
      <Canvas
        dpr={[1, 1.5]}
        frameloop={paused ? "demand" : "always"}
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

        <CameraRig overview={points} extras={extras} focus={focus} frame={frame} />
        <FloorRing radius={ring.radius} half={ring.half} online={online} />
        <FloorLogo layout={layout} agents={agents} online={online} />
        <Dial layout={layout} online={online} onMove={onDialMove} {...dial} />
        <RoomShell layout={layout} background={BACKGROUND} online={online} />

        <Suspense fallback={null}>
          {agents.map((agent, index) => {
            const placement = layout.stations[index];
            if (!placement) return null;
            const partner = partners.get(agent.id);
            const seat = layout.stations[agents.findIndex((a) => a.id === partner?.id)];
            return (
              <group
                key={agent.id}
                position={placement.position}
                rotation={[0, placement.rotationY, 0]}
              >
                {selectedId === agent.id && <NameTagAnchor onMove={moveLabel} />}
                <OperatorStation
                  agent={agent}
                  selected={selectedId === agent.id}
                  talksTo={seat?.position}
                  role={partner?.role}
                  onSelect={onSelect}
                />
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
