"use client";
/* eslint-disable react-hooks/immutability -- uniforms are driven imperatively
   every frame by design. */

import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { RingGeometry, ShaderMaterial } from "three";
import { useMediaQuery } from "@/src/hooks/useMediaQuery";

interface FloorRingProps {
  radius: number;
  /** Radians to each side. */
  half: number;
  online: boolean;
}

/**
 * The line behind the chairs is the room's lifeline: with the Gateway connected
 * a heartbeat runs from its middle to both ends. Without it the line is red,
 * broken into dashes and still.
 */
export default function FloorRing({ radius, half, online }: FloorRingProps) {
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const geometry = useMemo(
    () => new RingGeometry(radius - 0.045, radius + 0.045, 160, 1, Math.PI / 2 - half, 2 * half),
    [radius, half],
  );
  const material = useMemo(
    () =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        uniforms: { clock: { value: 0 }, alive: { value: 1 }, shape: { value: [1, 1] } },
        vertexShader: `
          varying vec2 spot;
          void main() {
            spot = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform float clock;
          uniform float alive;
          uniform float shape[2];  // radius, half angle
          varying vec2 spot;
          void main() {
            float across = abs(length(spot) - shape[0]) / 0.045;
            float along = abs(atan(spot.x, spot.y)) / shape[1];
            float line = smoothstep(0.42, 0.28, across);
            float halo = pow(max(1.0 - across, 0.0), 2.0);
            // Two beats close together, then a pause, like a heart
            float front = fract(clock / 3.6) * 2.6;
            float beat = exp(-pow((along - front) * 9.0, 2.0)) + 0.6 * exp(-pow((along - front + 0.28) * 9.0, 2.0));
            float dash = step(0.5, fract(along * shape[1] * shape[0] * 3.0));
            vec3 cyan = vec3(0.33, 0.78, 0.84) * (0.8 + 0.9 * beat);
            vec3 red = vec3(1.0, 0.27, 0.32) * (0.65 + 0.35 * sin(clock * 2.4));
            vec3 color = mix(red, cyan, alive);
            float cover = line * mix(0.9 * dash, 0.78, alive) + halo * alive * beat * 0.7;
            gl_FragColor = vec4(color, clamp(cover, 0.0, 1.0));
          }`,
      }),
    [],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame(({ clock }, dt) => {
    const { uniforms } = material;
    uniforms.shape.value = [radius, half];
    if (!still) uniforms.clock.value = clock.elapsedTime;
    const goal = online ? 1 : 0;
    uniforms.alive.value += (goal - uniforms.alive.value) * (still ? 1 : 1 - Math.exp(-Math.min(dt, 0.08) * 3));
  });
  return (
    <mesh geometry={geometry} material={material} position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} />
  );
}
