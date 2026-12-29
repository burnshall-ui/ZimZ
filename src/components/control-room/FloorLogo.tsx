"use client";
/* eslint-disable react-hooks/immutability -- uniforms are driven imperatively
   every frame by design. */

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AddEquation,
  BufferGeometry,
  CanvasTexture,
  Color,
  CustomBlending,
  DoubleSide,
  Float32BufferAttribute,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector3,
  Vector4,
} from "three";
import { useMediaQuery } from "@/src/hooks/useMediaQuery";
import { agentStatus } from "@/src/lib/agentStatus";
import { floorTraces, logoPlace, traceMesh, type LogoPlace } from "@/src/lib/floorTraces";
import type { ArcLayout } from "@/src/lib/stationLayout";
import type { Agent, AgentStatus } from "@/src/types/agent";

// Light painted onto the floor: no lamps, two draw calls, and the movement is
// nothing but a clock handed to the shader.

/** Metres between two pulses and metres per second. */
const PULSE_GAP = 2.6;
const PULSE_SPEED = 0.85;
/** One breath of the name, and the time between two sheens running through it. */
const BREATH_SECONDS = 6;
const SHEEN_SECONDS = 9;

/** How bright a trace rests, and how strong the pulses on it are. */
const flow: Record<AgentStatus, { rest: number; pulse: number }> = {
  working: { rest: 0.2, pulse: 0.85 },
  collaborating: { rest: 0.24, pulse: 0.95 },
  waiting: { rest: 0.45, pulse: 0 },
  idle: { rest: 0.13, pulse: 0 },
};

/** Light adds up, `alpha` only covers what lies below. */
const glow = {
  transparent: true,
  depthWrite: false,
  toneMapped: false,
  side: DoubleSide,
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
} as const;

function useTraces(layout: ArcLayout) {
  const traces = useMemo(() => {
    const { scale } = logoPlace(layout);
    const { positions, coords, indices } = traceMesh(floorTraces(layout), 0.17 * scale);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("coord", new Float32BufferAttribute(coords, 4));
    geometry.setIndex(indices);
    const count = Math.max(layout.stations.length, 1);
    const material = new ShaderMaterial({
      ...glow,
      uniforms: {
        clock: { value: 0 },
        // Colour, and in w the strength of the pulses
        light: { value: Array.from({ length: count }, () => new Vector4()) },
        rest: { value: new Array<number>(count).fill(0) },
        alive: { value: 1 },
      },
      vertexShader: `
        attribute vec4 coord;
        uniform vec4 light[${count}];
        uniform float rest[${count}];
        varying vec3 place;
        varying vec4 tint;
        varying float calm;
        void main() {
          place = coord.xyz;
          int desk = int(coord.w + 0.5);
          tint = light[desk];
          calm = rest[desk];
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float clock;
        uniform float alive;
        varying vec3 place;
        varying vec4 tint;
        varying float calm;
        void main() {
          float across = abs(place.y);
          float line = smoothstep(0.17, 0.07, across);
          float halo = pow(1.0 - across, 3.0);
          // A comet from the desk to the name: sharp in front, fading behind
          float behind = fract(place.x / ${PULSE_GAP.toFixed(2)} + clock);
          float comet = exp(-behind * 7.0) * smoothstep(0.0, 0.03, behind) * tint.w;
          float ends = smoothstep(0.0, 0.25, place.x) * smoothstep(0.0, 0.06, place.z);
          float power = (line * (calm + comet) + halo * (0.1 * calm + 0.45 * comet)) * ends;
          gl_FragColor = vec4(mix(vec3(0.45, 0.1, 0.13) * line * ends, tint.rgb * power, alive), 0.0);
        }`,
    });
    return { geometry, material };
  }, [layout]);
  useEffect(
    () => () => {
      traces.geometry.dispose();
      traces.material.dispose();
    },
    [traces],
  );
  return traces;
}

/** The name as three masks in one picture: red the face, green the edge, blue the halo. */
function drawName(family: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 320;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#000";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.font = `900 212px ${family}`;
  c.textBaseline = "middle";
  c.lineJoin = "round";
  c.globalCompositeOperation = "lighter";
  const letters = [..."ZIMZ"];
  const space = 34;
  const widths = letters.map((letter) => c.measureText(letter).width);
  const total = widths.reduce((a, b) => a + b, 0) + space * (letters.length - 1);
  // The canvas only squeezes, never cuts, whatever font turns up.
  const fit = Math.min(1, 860 / total);
  c.translate(canvas.width / 2, canvas.height / 2 + 8);
  c.scale(fit, 1);
  let x = -total / 2;
  letters.forEach((letter, i) => {
    c.shadowColor = "#00f";
    c.shadowBlur = 34;
    c.strokeStyle = "#00f";
    c.lineWidth = 5;
    c.strokeText(letter, x, 0);
    c.shadowBlur = 0;
    c.fillStyle = "#f00";
    c.fillText(letter, x, 0);
    c.strokeStyle = "#0f0";
    c.lineWidth = 6;
    c.strokeText(letter, x, 0);
    x += widths[i] + space;
  });
  const map = new CanvasTexture(canvas);
  map.anisotropy = 8;
  return map;
}

function useName() {
  const [map, setMap] = useState<CanvasTexture | null>(null);
  useEffect(() => {
    let current: CanvasTexture | null = null;
    let left = false;
    const family = getComputedStyle(document.body).getPropertyValue("--font-orbitron") || "sans-serif";
    // Without the font the browser would silently draw the name in another one.
    const ready = document.fonts.load(`900 212px ${family}`).catch(() => {});
    void ready.then(() => {
      if (!left) setMap((current = drawName(family)));
    });
    return () => {
      left = true;
      current?.dispose();
    };
  }, []);
  return map;
}

/** The strip of floor the name lies on, slightly larger than the letters. */
function nameArea({ scale, inner, outer, halfAngle }: LogoPlace) {
  const margin = 0.12 * scale;
  return { low: inner - margin, high: outer + margin, half: halfAngle * 1.08 };
}

function nameGeometry(place: LogoPlace) {
  const { low, high, half } = nameArea(place);
  const positions: number[] = [];
  const indices: number[] = [];
  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const angle = ((2 * i) / steps - 1) * half;
    // Straight edges cut the corner of an arc, a little extra keeps it inside.
    for (const r of [low * 0.998, high * 1.002]) {
      positions.push(r * Math.sin(angle), 0, -r * Math.cos(angle));
    }
    if (i > 0) {
      const k = 2 * i;
      indices.push(k - 2, k, k - 1, k - 1, k, k + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** Red without the Gateway, back to normal with it, never abruptly. */
function fadeTo({ uniforms: { alive } }: ShaderMaterial, online: boolean, still: boolean, dt: number) {
  alive.value += (Number(online) - alive.value) * (still ? 1 : 1 - Math.exp(-Math.min(dt, 0.08) * 3));
}

function Name({ layout, still, online }: { layout: ArcLayout; still: boolean; online: boolean }) {
  const map = useName();
  const geometry = useMemo(() => nameGeometry(logoPlace(layout)), [layout]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        ...glow,
        uniforms: { map: { value: null }, area: { value: new Vector3() }, breath: { value: 0.5 }, sheen: { value: -1 }, alive: { value: 1 } },
        vertexShader: `
          varying vec2 spot;
          void main() {
            spot = position.xz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D map;
          uniform float breath;
          uniform float sheen;
          uniform float alive;
          uniform vec3 area;
          varying vec2 spot;
          void main() {
            // Bends the straight text along the arc, exactly for every pixel
            vec2 at = vec2(
              atan(spot.x, -spot.y) / area.z * 0.5 + 0.5,
              (length(spot) - area.x) / (area.y - area.x)
            );
            vec3 mask = texture2D(map, at).rgb;
            float sweep = exp(-pow((at.x + at.y * 0.12 - sheen) * 9.0, 2.0));
            vec3 cyan = mix(vec3(1.0, 0.24, 0.3), vec3(0.13, 0.83, 0.93), alive);
            vec3 face = mix(vec3(0.05, 0.085, 0.12), mix(vec3(0.2, 0.05, 0.07), vec3(0.11, 0.24, 0.31), alive), breath * 0.5 + sweep * alive);
            float cover = mask.r * 0.92;
            vec3 light = cyan * (mask.g * (0.42 + 0.3 * breath + 0.5 * sweep) + mask.b * (0.05 + 0.12 * breath + 0.12 * sweep));
            gl_FragColor = vec4(face * cover + light, cover);
          }`,
      }),
    [],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => {
    material.uniforms.map.value = map;
  }, [material, map]);
  useEffect(() => {
    const { low, high, half } = nameArea(logoPlace(layout));
    material.uniforms.area.value.set(low, high, half);
  }, [material, layout]);
  useFrame(({ clock }, dt) => {
    fadeTo(material, online, still, dt);
    if (still) return;
    const time = clock.elapsedTime;
    material.uniforms.breath.value = 0.5 + 0.5 * Math.sin((time * 2 * Math.PI) / BREATH_SECONDS);
    // Runs through in the first two seconds, the rest of the time it is far away.
    material.uniforms.sheen.value = -0.4 + ((time % SHEEN_SECONDS) / 2) * 1.8;
  });
  return map && <mesh geometry={geometry} material={material} position={[0, 0.004, 0]} raycast={() => null} />;
}

interface FloorLogoProps {
  layout: ArcLayout;
  /** In seating order, like the layout's stations. */
  agents: Pick<Agent, "status">[];
  online: boolean;
}

export default function FloorLogo({ layout, agents, online }: FloorLogoProps) {
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const { geometry, material } = useTraces(layout);
  const lit = useRef<ShaderMaterial | null>(null);
  const tint = useMemo(() => new Color(), []);

  useFrame(({ clock }, dt) => {
    fadeTo(material, online, still, dt);
    const time = clock.elapsedTime;
    const { light, rest, clock: pulses } = material.uniforms;
    // Status changes fade, only a new set of traces starts out lit.
    const blend = still || lit.current !== material ? 1 : 1 - Math.exp(-Math.min(dt, 0.08) * 4);
    lit.current = material;
    agents.forEach(({ status }, desk) => {
      const goal: Vector4 | undefined = light.value[desk];
      if (!goal) return;
      // Straight into the picture, without the detour over linear colours
      tint.set(agentStatus[status].color).convertLinearToSRGB();
      const { rest: calm, pulse } = flow[status];
      const wave = status === "waiting" && !still ? 0.22 * Math.sin((time * 2 * Math.PI) / 1.6) : 0;
      goal.x += (tint.r - goal.x) * blend;
      goal.y += (tint.g - goal.y) * blend;
      goal.z += (tint.b - goal.z) * blend;
      goal.w += ((still ? 0 : pulse) - goal.w) * blend;
      rest.value[desk] += (calm + wave - rest.value[desk]) * blend;
    });
    if (!still) pulses.value = ((time * PULSE_SPEED) / PULSE_GAP) % 1;
  });

  return (
    <group>
      <mesh geometry={geometry} material={material} position={[0, 0.005, 0]} raycast={() => null} />
      <Name layout={layout} still={still} online={online} />
    </group>
  );
}
