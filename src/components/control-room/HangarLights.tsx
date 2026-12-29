"use client";
/* eslint-disable react-hooks/immutability -- uniforms are driven imperatively
   every frame by design. */

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, ShaderMaterial, Vector2 } from "three";
import { hangarLights, KIND, type ViewName } from "@/src/lib/hangarLights";

const vertexShader = `
  attribute vec3 tint;
  attribute vec4 beat;   // kind, phase, size, period
  attribute float seed;
  uniform float clock;
  uniform float pixels;  // half the picture height
  varying vec3 glow;
  varying float heat;

  float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

  // Welders work in bursts: a different length every time, then a pause.
  float burst(float time, float phase, float period) {
    float turn = time / period + phase;
    return step(0.08, fract(turn)) * step(fract(turn), 0.35 + 0.4 * hash(floor(turn) + phase));
  }

  void main() {
    float kind = beat.x;
    float phase = beat.y;
    float size = beat.z;
    float period = beat.w;
    float turn = clock / period + phase;
    float sway = 0.5 + 0.5 * sin(turn * 6.28318);
    float power = 0.0;
    vec2 shift = vec2(0.0);
    heat = 0.0;

    if (kind < ${KIND.blink}.5) {
      power = 0.9 * pow(sway, 5.0);
    } else if (kind < ${KIND.breathe}.5) {
      power = 0.1 + 0.4 * sway;
    } else if (kind < ${KIND.weld}.5) {
      float flicker = 0.35 + 0.65 * hash(floor(clock * 22.0) + phase * 91.0);
      power = burst(clock, phase, period) * flicker;
      heat = power;
    } else if (kind < ${KIND.spark}.5) {
      // Thrown off the weld and falling, each time in another direction
      float life = 0.75;
      float flight = clock / life + seed;
      float age = fract(flight) * life;
      float throwing = floor(flight) + seed * 57.0;
      vec2 speed = vec2((hash(throwing) - 0.5) * 3.4, 0.5 + 1.5 * hash(throwing + 3.7));
      shift = speed * age - vec2(0.0, 3.2 * age * age);
      power = burst(clock - age, phase, period) * (1.0 - age / life) * 1.3;
    } else if (kind < ${KIND.star}.5) {
      power = 0.25 + 0.55 * sway * (0.5 + 0.5 * sin(clock * (1.1 + seed) + seed * 40.0));
    } else {
      // Far away, crossing the gate in 15 of its ${41} seconds
      float way = fract(turn) * period / 15.0;
      shift = (way - 0.5) * vec2(4.6, -0.5);
      power = way < 1.0 ? smoothstep(0.0, 0.12, way) * smoothstep(1.0, 0.88, way) : 0.0;
    }

    glow = tint * power;
    vec4 place = modelViewMatrix * vec4(position, 1.0);
    place.xy += shift;
    gl_Position = projectionMatrix * place;
    // The hangar floor rises towards the viewer and would cut off the lower half
    // of a glow. So its depth counts as three metres closer, the window frames
    // are still well in front of that.
    vec4 closer = projectionMatrix * vec4(place.xyz * (1.0 - 3.0 / length(place.xyz)), 1.0);
    gl_Position.z = closer.z / closer.w * gl_Position.w;
    gl_PointSize = power > 0.003 ? size * pixels * projectionMatrix[1][1] / -place.z : 0.0;
  }`;

const fragmentShader = `
  varying vec3 glow;
  varying float heat;
  void main() {
    float away = 2.0 * length(gl_PointCoord - 0.5);
    float core = exp(-away * away * 14.0);
    float halo = pow(max(1.0 - away, 0.0), 2.0) * 0.32;
    gl_FragColor = vec4(glow * (core + halo) + vec3(0.8 * heat * exp(-away * away * 70.0)), 1.0);
  }`;

interface HangarLightsProps {
  view: ViewName;
  distance: number;
  still: boolean;
}

/** All lights are points of a single draw call, the shader does the rest. */
export default function HangarLights({ view, distance, still }: HangarLightsProps) {
  const geometry = useMemo(() => {
    const lights = hangarLights(view, distance);
    const points = new BufferGeometry();
    const put = (name: string, width: number, values: (light: (typeof lights)[number]) => number[]) =>
      points.setAttribute(name, new Float32BufferAttribute(lights.flatMap(values), width));
    put("position", 3, (l) => l.position);
    // Straight into the picture, without the detour over linear colours
    put("tint", 3, (l) => new Color(l.color).convertLinearToSRGB().toArray());
    put("beat", 4, (l) => [l.kind, l.phase, l.size, l.period]);
    put("seed", 1, (l) => [l.seed]);
    return points;
  }, [view, distance]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { clock: { value: 0 }, pixels: { value: 1 } },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: AdditiveBlending,
      }),
    [],
  );
  const buffer = useMemo(() => new Vector2(), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock, gl }) => {
    material.uniforms.pixels.value = gl.getDrawingBufferSize(buffer).y / 2;
    // Standing still, no welder is caught in the middle of a flash.
    material.uniforms.clock.value = still ? 0 : clock.elapsedTime;
  });
  return <points geometry={geometry} material={material} raycast={() => null} />;
}
