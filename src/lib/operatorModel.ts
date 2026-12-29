import {
  type AnimationClip,
  type Bone,
  BufferAttribute,
  BufferGeometry,
  FrontSide,
  type Material,
  Matrix3,
  Matrix4,
  Mesh,
  Object3D,
  PropertyBinding,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
} from "three";

// ──────────────────────────────────────────────
// The exported station consists of more than a hundred small meshes, and each
// one is a separate draw call, for every robot, in every frame. Here they
// become a single mesh with one draw call per material.
//
// The moving parts keep moving: every part is tied to its animated node like
// skin to a bone, rigidly and to one bone only. Clips, node names and looks
// stay as exported.
// ──────────────────────────────────────────────

export interface OperatorModel {
  geometry: BufferGeometry;
  materials: Material[];
  /** The node tree without its meshes. */
  rig: Object3D;
  /** Names of the nodes that carry geometry, in bone order. The first is the root. */
  bones: string[];
}

/** Everything the station can reach, chair rolled back and arm raised included. */
const REACH = new Sphere(new Vector3(0, 0.75, -0.2), 1.6);

export function mergeOperator(scene: Object3D, animations: AnimationClip[]): OperatorModel {
  const animated = new Set(
    animations.flatMap((clip) =>
      clip.tracks.map((track) => PropertyBinding.parseTrackName(track.name).nodeName),
    ),
  );
  scene.updateMatrixWorld(true);

  // Parts by material, each with the node that moves it.
  const parts = new Map<Material, { mesh: Mesh; owner: Object3D }[]>();
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    if (Array.isArray(node.material)) throw new Error("Expected one material per mesh: " + node.name);
    let owner: Object3D = node;
    while (owner !== scene && !animated.has(owner.name)) owner = owner.parent!;
    const list = parts.get(node.material) ?? [];
    list.push({ mesh: node, owner });
    parts.set(node.material, list);
  });

  const all = [...parts.values()].flat();
  const owners = [scene, ...new Set(all.map((part) => part.owner).filter((owner) => owner !== scene))];
  const vertices = all.reduce((sum, { mesh }) => sum + mesh.geometry.getAttribute("position").count, 0);
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const skinIndex = new Uint16Array(vertices * 4);
  const skinWeight = new Float32Array(vertices * 4);
  const index: number[] = [];
  const geometry = new BufferGeometry();

  const toOwner = new Matrix4();
  const turn = new Matrix3();
  const v = new Vector3();
  let next = 0;
  [...parts.values()].forEach((list, material) => {
    const start = index.length;
    for (const { mesh, owner } of list) {
      toOwner.copy(owner.matrixWorld).invert().multiply(mesh.matrixWorld);
      turn.getNormalMatrix(toOwner);
      const from = mesh.geometry;
      const at = from.getAttribute("position");
      const facing = from.getAttribute("normal");
      const bone = owners.indexOf(owner);
      for (let i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).applyMatrix4(toOwner).toArray(position, (next + i) * 3);
        v.fromBufferAttribute(facing, i).applyMatrix3(turn).normalize().toArray(normal, (next + i) * 3);
        skinIndex[(next + i) * 4] = bone;
        skinWeight[(next + i) * 4] = 1;
      }
      const count = from.index?.count ?? at.count;
      for (let i = 0; i < count; i++) index.push(next + (from.index ? from.index.getX(i) : i));
      next += at.count;
    }
    geometry.addGroup(start, index.length - start, material);
  });
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("normal", new BufferAttribute(normal, 3));
  geometry.setAttribute("skinIndex", new BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new BufferAttribute(skinWeight, 4));
  geometry.setIndex(index);

  // Exported as double-sided, but every part is a closed solid: nobody ever sees
  // the inside, so the GPU need not draw it. A test guards this for new exports.
  const materials = [...parts.keys()];
  for (const material of materials) material.side = FrontSide;

  const keep = new Set<Object3D>();
  for (let node of owners) for (; node && !keep.has(node); node = node.parent!) keep.add(node);
  const bare = (node: Object3D): Object3D => {
    const copy = new Object3D();
    copy.name = node.name;
    copy.position.copy(node.position);
    copy.quaternion.copy(node.quaternion);
    copy.scale.copy(node.scale);
    node.children.filter((child) => keep.has(child)).forEach((child) => copy.add(bare(child)));
    return copy;
  };

  return {
    geometry,
    materials,
    rig: bare(scene),
    bones: owners.map((owner) => owner.name),
  };
}

/** One robot. Shares geometry with all others and has its own pose and materials. */
export function createOperator(model: OperatorModel, materials: Material[]) {
  const root = model.rig.clone(true);
  const bones = model.bones.map((name, i) => (i === 0 ? root : root.getObjectByName(name)!));
  // Vertices already are in their bone's space, so there is no rest pose to undo.
  // A skeleton only reads the nodes' world matrices, they need not be Bones.
  const skeleton = new Skeleton(bones as Bone[], bones.map(() => new Matrix4()));
  const mesh = new SkinnedMesh(model.geometry, materials);
  mesh.bind(skeleton, new Matrix4());
  mesh.boundingSphere = REACH.clone();
  // Testing every triangle on the CPU is far too slow, the station has a hit box.
  mesh.raycast = () => {};
  root.add(mesh);
  return { root, mesh, skeleton };
}
