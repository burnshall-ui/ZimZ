"use client";

import { Suspense, useEffect, useMemo } from "react";
import { useLoader, useThree } from "@react-three/fiber";
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  SRGBColorSpace,
  TextureLoader,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HALL_VIEWS, HALL_WALL, hallMesh, type HallView } from "@/src/lib/hallBackdrop";
import { wallPoint, type RoomWall } from "@/src/lib/stationLayout";

/** Width of one window in metres. */
const PANE = 1.4;

/** Top edge of the glass. Upright phones see much more of the wall. */
const GLASS_TOP = { wide: 2.45, tall: 5 };
const SILL = 0.645;

const PANEL = "#17202b";
const INSET = "#243140";
const METAL = "#4b5a6a";
const SHADE = "#0c131c";
const WARM = "#ffd9a6";
const COOL = "#a4eef7";
/** Dims the hall, so the robots stay the brightest thing in the room. */
const HALL_TINT = "#c8d0dc";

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

interface HallProps {
  view: HallView;
  distance: number;
  onReady: () => void;
}

function Hall({ view, distance, onReady }: HallProps) {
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
    <mesh geometry={geometry}>
      <meshBasicMaterial color={HALL_TINT} map={map} map-colorSpace={SRGBColorSpace} map-anisotropy={4} toneMapped={false} fog={false} />
    </mesh>
  );
}

interface WindowFrontProps {
  wall: RoomWall;
  background: string;
  /** Upright screen: higher windows and the picture made for it. */
  tall: boolean;
  visible: boolean;
  /** The hall is loaded and on the GPU. */
  onReady: () => void;
}

export default function WindowFront({ wall, background, tall, visible, onReady }: WindowFrontProps) {
  const top = (tall ? GLASS_TOP.tall : GLASS_TOP.wide) * (wall.distance / HALL_WALL);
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
        <Hall view={tall ? HALL_VIEWS.tall : HALL_VIEWS.wide} distance={wall.distance} onReady={onReady} />
      </Suspense>
    </group>
  );
}
