import { readFileSync } from "node:fs";
import { AnimationMixer, Mesh, Vector3, type Material, type Object3D } from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { createOperator, mergeOperator, type OperatorModel } from "@/src/lib/operatorModel";

let gltf: GLTF;
let model: OperatorModel;

beforeAll(async () => {
  const file = readFileSync("public/models/ZIMZ-Focus.glb");
  const data = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  gltf = await new GLTFLoader().parseAsync(data as ArrayBuffer, "");
  model = mergeOperator(gltf.scene, gltf.animations);
});

function pose(root: Object3D, clip: string, time: number) {
  const mixer = new AnimationMixer(root);
  mixer.clipAction(gltf.animations.find((a) => a.name === clip)!).play();
  mixer.setTime(time);
  // Somewhere in the room, turned like a station on the arc.
  root.position.set(1.5, 0, -3);
  root.rotation.y = -0.5;
  root.updateMatrixWorld(true);
}

/** World positions of all corners, in the order the merge uses. */
function exportedCorners(root: Object3D) {
  const byMaterial = new Map<Material, Vector3[]>();
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const list = byMaterial.get(node.material) ?? [];
    const at = node.geometry.getAttribute("position");
    for (let i = 0; i < at.count; i++) {
      list.push(new Vector3().fromBufferAttribute(at, i).applyMatrix4(node.matrixWorld));
    }
    byMaterial.set(node.material, list);
  });
  return [...byMaterial.values()].flat();
}

describe("merged operator", () => {
  it("needs one draw call per material", () => {
    expect(model.geometry.groups).toHaveLength(gltf.parser.json.materials.length);
    let triangles = 0;
    gltf.scene.traverse((n) => {
      if (n instanceof Mesh) triangles += (n.geometry.index?.count ?? n.geometry.getAttribute("position").count) / 3;
    });
    expect(model.geometry.index!.count / 3).toBe(triangles);
  });

  it.each(["working", "collaborating", "waiting", "idle", "turn", "listen", "talk", "raise", "ask"])(
    "moves every corner exactly like the export: %s",
    (clip) => {
      const exported = gltf.scene.clone(true);
      const { root, mesh, skeleton } = createOperator(model, model.materials);
      const { duration } = gltf.animations.find((a) => a.name === clip)!;
      for (const time of [0, duration * 0.4, duration * 0.85]) {
        pose(exported, clip, time);
        pose(root, clip, time);
        skeleton.update();
        const corners = exportedCorners(exported);
        const at = model.geometry.getAttribute("position");
        expect(at.count).toBe(corners.length);
        let worst = 0;
        const v = new Vector3();
        for (let i = 0; i < at.count; i += 7) {
          mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
          worst = Math.max(worst, v.distanceTo(corners[i]));
        }
        expect(worst).toBeLessThan(1e-4);
      }
    },
  );

  it("only has closed parts, so their inside can be skipped", () => {
    const open: string[] = [];
    gltf.scene.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const at = node.geometry.getAttribute("position");
      const corner = (i: number) =>
        [at.getX(i), at.getY(i), at.getZ(i)].map((k) => Math.round(k * 1e5)).join();
      // In a closed solid every edge is used once in each direction.
      const edges = new Map<string, number>();
      const index = node.geometry.index!;
      for (let t = 0; t < index.count; t += 3) {
        const c = [0, 1, 2].map((k) => corner(index.getX(t + k)));
        if (new Set(c).size < 3) continue;
        c.forEach((a, k) => {
          const b = c[(k + 1) % 3];
          const key = a < b ? a + "|" + b : b + "|" + a;
          edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1));
        });
      }
      if ([...edges.values()].some((sum) => sum !== 0)) open.push(node.name);
    });
    expect(open).toEqual([]);
  });

  it("never leaves the sphere used for culling", () => {
    const { root, mesh, skeleton } = createOperator(model, model.materials);
    const v = new Vector3();
    for (const clip of gltf.animations) {
      const mixer = new AnimationMixer(root);
      mixer.clipAction(clip).play();
      for (const share of [0, 0.5, 0.99]) {
        mixer.setTime(clip.duration * share);
        root.updateMatrixWorld(true);
        skeleton.update();
        for (let i = 0; i < model.geometry.getAttribute("position").count; i += 11) {
          expect(mesh.boundingSphere!.containsPoint(mesh.getVertexPosition(i, v))).toBe(true);
        }
      }
      mixer.stopAllAction();
    }
  });
});
