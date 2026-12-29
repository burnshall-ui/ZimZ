"use client";
/* eslint-disable react-hooks/immutability -- uniforms are driven imperatively
   every frame by design. */

import { Suspense, useEffect, useMemo } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  SRGBColorSpace,
  TextureLoader,
  Vector4,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import HangarLights from "@/src/components/control-room/HangarLights";
import { useMediaQuery } from "@/src/hooks/useMediaQuery";
import { HALL_VIEWS, HALL_WALL, hallMesh } from "@/src/lib/hallBackdrop";
import { energyRing, type ViewName } from "@/src/lib/hangarLights";
import { wallPoint, type RoomWall } from "@/src/lib/stationLayout";

/** Width of one window in metres. */
const PANE = 1.4;

const SILL = 0.645;

const PANEL = "#17202b";
const INSET = "#243140";
const METAL = "#4b5a6a";
const SHADE = "#0c131c";
const WARM = "#ffd9a6";
const COOL = "#a4eef7";
/** Dims the hall, so the robots stay the brightest thing in the room. */
const HALL_TINT = "#e2e7ee";

type Vec = [x: number, y: number, z: number];

/** Collects boxes and merges them, so the whole front is two draw calls. */
class Boxes {
  private parts: BufferGeometry[] = [];

  constructor(private wall: RoomWall) {}

  /** Local +Z faces the room. `fade` colours the top edge differently. */
  add(angle: number, centre: Vec, size: Vec, color: string, fade = color) {
    const box = new BoxGeometry(...size).translate(...centre);
    const [low, high] = [new Color(color), new Color(fade)];
    const y = box.getAttribute("position") as BufferAttribute;
    const colors: number[] = [];
    for (let i = 0; i < y.count; i++) {
      const tint = y.getY(i) > centre[1] ? high : low;
      colors.push(tint.r, tint.g, tint.b);
    }
    box.setAttribute("color", new Float32BufferAttribute(colors, 3));
    box.deleteAttribute("uv");
    const [x, z] = wallPoint(this.wall, angle);
    box.rotateY(-angle).translate(x, 0, z);
    this.parts.push(box);
  }

  merge() {
    const merged = mergeGeometries(this.parts);
    this.parts.forEach((part) => part.dispose());
    return merged;
  }
}

function buildFront(wall: RoomWall, top: number, background: string) {
  const panes = Math.round((2 * wall.halfSpan * wall.radius) / PANE);
  const step = (2 * wall.halfSpan) / panes;
  const solid = new Boxes(wall);
  // Unlit: light strips, and the dark wall above that fades into nothing.
  const flat = new Boxes(wall);
  const width = 2 * wall.radius * Math.tan(step / 2);

  for (let i = 0; i < panes; i++) {
    const angle = (i + 0.5) * step - wall.halfSpan;
    const box = (c: Vec, s: Vec, color: string, fade?: string) => solid.add(angle, c, s, color, fade);
    // Parapet, its foot in the shade and its top lit by the strip
    box([0, 0.31, -0.06], [width, 0.62, 0.12], SHADE, PANEL);
    box([0, 0.3, 0.02], [width - 0.1, 0.42, 0.06], PANEL, INSET);
    for (let k = 0; k < 4; k++) box([0, 0.23 + k * 0.045, 0.056], [width - 0.5, 0.016, 0.014], METAL);
    box([0, SILL, 0], [width + 0.02, 0.05, 0.3], METAL);
    // Header and crossbars
    box([0, top, -0.08], [width + 0.03, 0.26, 0.26], INSET, PANEL);
    for (let y = 1.7; y < top - 0.5; y += 1.6) box([0, y, -0.08], [width, 0.03, 0.05], INSET);

    flat.add(angle, [0, SILL - 0.033, 0.135], [width - 0.06, 0.016, 0.012], WARM);
    flat.add(angle, [0, top - 0.115, 0.055], [width - 0.06, 0.018, 0.012], COOL);
    flat.add(angle, [0, top + 1.63, -0.1], [width + 0.06, 3, 0.1], "#141d28", background);
    flat.add(angle, [0, top + 8.1, -0.1], [width + 0.06, 10, 0.1], background);
  }
  for (let i = 0; i <= panes; i++) {
    const angle = i * step - wall.halfSpan;
    solid.add(angle, [0, (SILL + top) / 2, -0.06], [0.075, top - SILL, 0.2], PANEL, INSET);
    solid.add(angle, [0, 0.33, 0.05], [0.1, 0.66, 0.06], SHADE, PANEL);
  }
  return { solid: solid.merge(), flat: flat.merge() };
}

/** Lets the energy ring in the picture shimmer: light runs around it in waves. */
function useShimmer(name: ViewName, still: boolean, online: boolean) {
  const shimmer = useMemo(() => {
    const uniforms = { clock: { value: 0 }, alive: { value: 1 }, ring: { value: new Vector4(...energyRing(name)) } };
    const patch = (shader: WebGLProgramParametersWithUniforms) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float clock;\nuniform float alive;\nuniform vec4 ring;")
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          vec2 around = (vMapUv - ring.xy) / ring.zw;
          float away = length(around);
          float band = smoothstep(0.5, 0.8, away) * smoothstep(1.3, 1.02, away);
          float angle = atan(around.y, around.x);
          float wave = pow(0.5 + 0.5 * sin(angle * 2.0 - clock * 1.5), 3.0) + 0.6 * pow(0.5 + 0.5 * sin(angle * 5.0 + clock * 2.3), 6.0);
          float field = 0.12 * sin(clock * 0.8) * smoothstep(1.7, 0.0, away);
          diffuseColor.rgb *= 1.0 + alive * (1.1 * band * wave + field);
          // Without the Gateway the energy field is down: only a dull red glow is left
          float ember = dot(diffuseColor.rgb, vec3(0.2, 0.4, 0.4));
          float down = (1.0 - alive) * smoothstep(1.55, 1.05, away);
          diffuseColor.rgb = mix(diffuseColor.rgb, ember * vec3(0.5, 0.05, 0.07), down);`,
        );
    };
    return { uniforms, patch };
  }, [name]);
  useFrame(({ clock }, dt) => {
    const { clock: time, alive } = shimmer.uniforms;
    if (!still) time.value = clock.elapsedTime;
    alive.value += (Number(online) - alive.value) * (still ? 1 : 1 - Math.exp(-Math.min(dt, 0.08) * 3));
  });
  return shimmer.patch;
}

interface HallProps {
  name: ViewName;
  online: boolean;
  distance: number;
  onReady: () => void;
}

function Hall({ name, online, distance, onReady }: HallProps) {
  const view = HALL_VIEWS[name];
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const shimmer = useShimmer(name, still, online);
  const gl = useThree((state) => state.gl);
  const map = useLoader(TextureLoader, view.image, (loader) => loader.setCrossOrigin("use-credentials"));
  const geometry = useMemo(() => {
    const { positions, uvs, indices } = hallMesh(view, distance);
    const mesh = new BufferGeometry();
    mesh.setAttribute("position", new Float32BufferAttribute(positions, 3));
    mesh.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    mesh.setIndex(indices);
    return mesh;
  }, [view, distance]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  // Hand the picture to the GPU right away, also while this view is hidden.
  useEffect(() => {
    gl.initTexture(map);
    onReady();
  }, [gl, map, onReady]);
  return (
    // The picture has its final colours: no light, no tone mapping, no fog.
    <>
      <mesh geometry={geometry}>
        <meshBasicMaterial
          color={HALL_TINT}
          map={map}
          map-colorSpace={SRGBColorSpace}
          map-anisotropy={4}
          toneMapped={false}
          fog={false}
          onBeforeCompile={shimmer}
        />
      </mesh>
      <HangarLights view={name} distance={distance} still={still} />
    </>
  );
}

interface WindowFrontProps {
  wall: RoomWall;
  background: string;
  /** Upright screen, there is a picture made for it. */
  tall: boolean;
  /** Top edge of the glass in metres. */
  glassTop: number;
  visible: boolean;
  /** Connected to the Gateway. */
  online: boolean;
  /** The hall is loaded and on the GPU. */
  onReady: () => void;
}

export default function WindowFront({ wall, background, tall, glassTop, visible, online, onReady }: WindowFrontProps) {
  const top = glassTop * (wall.distance / HALL_WALL);
  const front = useMemo(() => buildFront(wall, top, background), [wall, top, background]);
  useEffect(
    () => () => {
      front.solid.dispose();
      front.flat.dispose();
    },
    [front],
  );
  return (
    <group visible={visible}>
      <mesh geometry={front.solid}>
        <meshStandardMaterial vertexColors metalness={0.35} roughness={0.55} />
      </mesh>
      <mesh geometry={front.flat}>
        <meshBasicMaterial vertexColors toneMapped={false} fog={false} />
      </mesh>
      <Suspense fallback={null}>
        <Hall name={tall ? "tall" : "wide"} online={online} distance={wall.distance} onReady={onReady} />
      </Suspense>
    </group>
  );
}
