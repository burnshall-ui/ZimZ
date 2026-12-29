"""Render the factory hall behind the Control Room windows as one flat picture.

The app shows a picture, not a 3D hall, so detail in here costs nothing at run
time. Every view is a panorama from the spot the overview camera looks from,
src/lib/hallBackdrop.ts holds the same numbers and has to match VIEWS.

    blender -b --python-exit-code 1 -P tools/blender/hall_backdrop.py -- tall out.png [scale] [samples] [threads]

The app currently shows a spaceship hangar instead, see tools/backdrop. This
render was its template, and it is the way to a new view with the right
perspective: render, let an image model redraw it, put it into public/backdrops.

Blender's axes: x right, y away from the room, z up. The room's windows stand
5.45 m in front of the origin, the hall floor lies 3.6 m below the room.
"""

import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

# eye (x, y, z), yaw range, pitch range in degrees, pixels per degree
VIEWS = {
    "tall": dict(eye=(0, -6.5, 7.5), yaw=28, pitch=(-52, 0), density=26),
    "wide": dict(eye=(0, -3.8, 5.0), yaw=48, pitch=(-52, 3), density=23),
}
FLOOR = -3.6

args = sys.argv[sys.argv.index("--") + 1:]
view, out = VIEWS[args[0]], os.path.abspath(args[1])
scale = float(args[2]) if len(args) > 2 else 1.0
samples = int(args[3]) if len(args) > 3 else 24
threads = int(args[4]) if len(args) > 4 else 3
width = round(2 * view["yaw"] * view["density"] * scale)
height = round((view["pitch"][1] - view["pitch"][0]) * view["density"] * scale)

random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def linear(color):
    rgb = [int(color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb) + (1,)


def material(name, color, metal=0.0, rough=0.5, glow=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = linear("#000000" if glow else color)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    if glow:
        p.inputs["Emission Color"].default_value = linear(color)
        p.inputs["Emission Strength"].default_value = glow
        # Small lamps are only seen, not sampled as light sources: less noise.
        m.cycles.emission_sampling = "NONE"
    return m


M = {
    "floor": material("floor", "#59616a", 0.1, 0.3),
    "slab": material("slab", "#4d555e", 0.1, 0.36),
    "lane": material("lane", "#2c6652", 0.0, 0.45),
    "yellow": material("yellow", "#eab31c", 0.0, 0.5),
    "white": material("white", "#c4ccd3", 0.2, 0.36),
    "dark": material("dark", "#222930", 0.4, 0.42),
    "blue": material("blue", "#1f5da3", 0.2, 0.4),
    "arm": material("arm", "#f2bd0d", 0.05, 0.32),
    "joint": material("joint", "#2d333a", 0.5, 0.4),
    "wood": material("wood", "#93703f", 0.0, 0.7),
    "belt": material("belt", "#14181c", 0.1, 0.6),
    "steel": material("steel", "#a5afb7", 0.9, 0.3),
    "copper": material("copper", "#ad6238", 0.6, 0.4),
    "wall": material("wall", "#3c4650", 0.2, 0.6),
    "inside": material("inside", "#9fdcff", glow=0.8),
    "screen": material("screen", "#59c8ff", glow=2.0),
    "green": material("green", "#35f0a0", glow=5.0),
    "amber": material("amber", "#ffb030", glow=5.0),
    "tube": material("tube", "#eaf4ff", glow=5.0),
    "dusk": material("dusk", "#3f6ea8", glow=0.5),
}


class Mesh:
    """Collects parts per material, so the whole hall is a handful of objects."""

    def __init__(self):
        self.parts = {}

    def add(self, name, points, faces, at):
        verts, polys = self.parts.setdefault(name, ([], []))
        start = len(verts)
        verts += [at @ Vector(p) for p in points]
        polys += [[i + start for i in f] for f in faces]

    def box(self, name, centre, size, at=Matrix()):
        x, y, z = (s / 2 for s in size)
        points = [(centre[0] + a * x, centre[1] + b * y, centre[2] + c * z) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]
        self.add(name, points, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], at)

    def rod(self, name, a, b, r, at=Matrix(), r2=None, n=18):
        a, b = Vector(a), Vector(b)
        turn = (b - a).to_track_quat("Z", "Y").to_matrix()
        ring = [(math.cos(2 * math.pi * i / n), math.sin(2 * math.pi * i / n)) for i in range(n)]
        points = [p + turn @ Vector((q * c, q * s, 0)) for p, q in ((a, r), (b, r if r2 is None else r2)) for c, s in ring]
        faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
        self.add(name, points, faces + [tuple(range(n))[::-1], tuple(range(n, 2 * n))], at)

    def build(self):
        for name, (verts, polys) in self.parts.items():
            mesh = bpy.data.meshes.new(name)
            mesh.from_pydata(verts, [], polys)
            mesh.materials.append(M[name])
            b = bmesh.new()
            b.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(b, faces=b.faces)
            b.to_mesh(mesh)
            b.free()
            obj = bpy.data.objects.new(name, mesh)
            scene.collection.objects.link(obj)
            bevel = obj.modifiers.new("bevel", "BEVEL")
            bevel.width, bevel.segments, bevel.limit_method, bevel.angle_limit = 0.022, 2, "ANGLE", math.radians(50)


hall = Mesh()
box, rod = hall.box, hall.rod


def place(x, y, turn=0.0):
    return Matrix.Translation((x, y, FLOOR)) @ Matrix.Rotation(turn, 4, "Z")


def machine(x, y, accent, busy, turn=0.0):
    """Machining centre with sliding door, control panel, tool changer and chip conveyor."""
    at = place(x, y, turn)
    box("dark", (0, 0, 0.14), (3.3, 2.1, 0.28), at)
    box("white", (0, 0, 1.3), (3.3, 2.1, 2.05), at)
    box(accent, (0, -1.02, 2.16), (3.32, 0.1, 0.24), at)
    box("dark", (-0.35, -1.05, 1.25), (1.9, 0.06, 1.45), at)
    box("inside", (-0.35, -1.09, 1.33), (1.55, 0.03, 1.0), at)
    box("dark", (-0.35, -1.115, 1.33), (0.06, 0.03, 1.05), at)
    box("joint", (-0.02, -1.108, 1.62), (0.26, 0.01, 0.42), at)
    box("steel", (-0.02, -1.109, 1.34), (0.07, 0.01, 0.16), at)
    box("copper", (-0.02, -1.109, 1.05), (0.34, 0.01, 0.17), at)
    box("joint", (-0.35, -1.108, 0.9), (1.5, 0.01, 0.14), at)
    for dx in (-0.48, -0.22):
        box("steel", (dx, -1.14, 1.3), (0.035, 0.05, 0.42), at)
    box("dark", (1.12, -1.16, 1.35), (0.62, 0.22, 1.05), at)
    box("screen", (1.12, -1.28, 1.58), (0.46, 0.01, 0.32), at)
    for row in range(3):
        for k in range(5):
            box("steel" if (row + k) % 4 else "amber", (0.96 + k * 0.08, -1.28, 1.3 - row * 0.08), (0.045, 0.012, 0.045), at)
    for k in range(6):
        box("joint", (-1.42, -1.055, 0.55 + k * 0.09), (0.28, 0.012, 0.035), at)
    box("dark", (-0.8, 0.4, 2.62), (1.1, 0.9, 0.6), at)
    box("white", (0.7, 0.5, 2.5), (0.9, 0.7, 0.35), at)
    rod("steel", (-0.8, 0.4, 2.9), (-0.8, 0.4, 3.15), 0.2, at)
    rod("joint", (0.2, 0.6, 2.35), (0.2, 0.6, 2.75), 0.09, at)
    rod("steel", (1.35, -0.7, 2.3), (1.35, -0.7, 2.62), 0.025, at)
    for k, name in enumerate(("green", "amber")):
        rod(name if (k == 0) == busy else "dark", (1.35, -0.7, 2.62 + k * 0.16), (1.35, -0.7, 2.76 + k * 0.16), 0.07, at)
    # Chip conveyor and bin on the left
    box("dark", (-2.0, 0.2, 0.45), (0.7, 0.55, 0.3), at)
    box("blue", (-2.15, 0.2, 0.2), (0.6, 0.75, 0.4), at)


def robot(x, y, turn, reach):
    at = place(x, y, turn)
    box("dark", (0, 0, 0.12), (1.1, 1.1, 0.24), at)
    rod("joint", (0, 0, 0.24), (0, 0, 0.5), 0.36, at)
    rod("arm", (0, 0, 0.5), (0, 0, 0.95), 0.4, at, 0.3)
    shoulder = Vector((0.12, 0, 1.05))
    elbow = shoulder + Vector((math.sin(reach) * 1.25, 0, math.cos(reach) * 1.25))
    wrist = elbow + Vector((1.15, 0, -0.18))
    tool = wrist + Vector((0.08, 0, -0.42))
    for p, r in ((shoulder, 0.27), (elbow, 0.23), (wrist, 0.13)):
        rod("joint", p + Vector((0, -0.27, 0)), p + Vector((0, 0.27, 0)), r, at)
        rod("steel", p + Vector((0, -0.285, 0)), p + Vector((0, 0.285, 0)), r * 0.45, at)
    rod("arm", shoulder, elbow, 0.2, at, 0.15)
    rod("arm", elbow - Vector((0.32, 0, -0.05)), wrist, 0.19, at, 0.1)
    rod("joint", shoulder + Vector((-0.2, 0.2, 0.1)), elbow + Vector((-0.25, 0.2, 0)), 0.035, at)
    rod("joint", wrist, tool, 0.08, at)
    for d in (-0.11, 0.11):
        box("steel", tuple(tool + Vector((0, d, -0.09))), (0.06, 0.04, 0.22), at)


def cell(x, y, turn=0.0):
    """Fenced robot with a conveyor."""
    robot(x - 0.4, y, turn + random.choice((-0.5, 0.35, -2.6)), random.choice((-0.25, 0.1, 0.3)))
    at = place(x, y, turn)
    for px in (-2.0, 2.0):
        for py in (-1.2, 0, 1.2):
            box("yellow", (px, py, 0.75), (0.07, 0.07, 1.5), at)
        for k in range(24):
            box("joint", (px, -1.15 + k * 0.1, 0.85), (0.012, 0.012, 1.2), at)
        for z in (0.25, 1.45):
            box("joint", (px, 0, z), (0.03, 2.4, 0.03), at)
    for k in range(40):
        box("joint", (-1.95 + k * 0.1, 1.2, 0.85), (0.012, 0.012, 1.2), at)
    for z in (0.25, 1.45):
        box("joint", (0, 1.2, z), (4, 0.03, 0.03), at)
    box("belt", (1.15, 0, 0.62), (0.7, 2.6, 0.08), at)
    for px in (0.78, 1.52):
        box("steel", (px, 0, 0.6), (0.05, 2.6, 0.16), at)
        for py in (-1.1, 0, 1.1):
            box("joint", (px, py, 0.28), (0.06, 0.06, 0.56), at)
    for k in range(4):
        box(random.choice(("steel", "blue", "copper")), (1.15, -1.0 + k * 0.62, 0.76), (0.32, 0.3, 0.2), at)
    box("dark", (-1.6, -0.9, 0.7), (0.5, 0.4, 1.4), at)
    box("screen", (-1.6, -1.11, 1.1), (0.3, 0.01, 0.2), at)


def pallet(x, y):
    at = place(x, y, random.uniform(-0.15, 0.15))
    for dy in (-0.33, 0, 0.33):
        box("wood", (0, dy, 0.05), (1.2, 0.1, 0.1), at)
    for k in range(6):
        box("wood", (-0.52 + k * 0.21, 0, 0.12), (0.16, 0.82, 0.03), at)
    for k in range(random.randint(2, 5)):
        h = random.uniform(0.22, 0.45)
        box(random.choice(("wood", "blue", "steel")), (random.uniform(-0.35, 0.35), random.uniform(-0.2, 0.2), 0.14 + h / 2), (0.42, 0.36, h), at)


def shuttle(x, y):
    """Driverless transport cart."""
    at = place(x, y)
    box("dark", (0, 0, 0.2), (1.5, 0.9, 0.3), at)
    box("arm", (0, -0.46, 0.2), (1.5, 0.02, 0.1), at)
    box("screen", (0, -0.475, 0.3), (1.3, 0.01, 0.03), at)
    box("steel", (0, 0, 0.38), (1.3, 0.8, 0.06), at)
    for dx in (-0.38, 0.05, 0.42):
        box(random.choice(("blue", "copper", "steel")), (dx, 0, 0.56), (0.32, 0.5, 0.3), at)


# Floor slabs with joints, green walkways with yellow edges
box("slab", (0, 26, FLOOR - 0.08), (120, 76, 0.1))
for i in range(-12, 12):
    for j in range(-2, 11):
        box("floor", (i * 5 + 2.5, j * 5 + 2.5, FLOOR - 0.02), (4.97, 4.97, 0.04))
ROWS = (14.4, 21.1, 27.8, 34.5)
for y in ROWS:
    box("lane", (0, y - 2.8, FLOOR + 0.004), (120, 1.15, 0.008))
    for d in (-3.43, -2.17):
        box("yellow", (0, y + d, FLOOR + 0.008), (120, 0.1, 0.01))
for i in range(-10, 11):
    box("yellow", (i * 4.75 + 2.37, 12.9, FLOOR + 0.006), (0.08, 3.0, 0.008))
for row, y in enumerate(ROWS):
    for c in range(-8, 9):
        x = c * 4.75 + (row % 2) * 2.3
        if (c + row) % 2 == 0:
            cell(x, y)
        else:
            machine(x, y, "blue" if c % 4 in (0, 1) else "arm", random.random() < 0.75)
        if random.random() < 0.45:
            pallet(x + 2.45, y - 1.1)
for x in (-11, -4.6, 1.2, 7.4, 13.5):
    shuttle(x, ROWS[0] - 2.85)
for x in (-5.2, -1.4, 4.9):
    pallet(x, 9.4)
# Beside the room, turned towards it: wide screens look past the first row
for side in (-1, 1):
    machine(side * 10.8, 8.4, "arm" if side > 0 else "blue", True, side * -0.55)
    cell(side * 15.6, 7.0, side * -0.7)
    machine(side * 19.4, 3.2, "blue" if side > 0 else "arm", True, side * -0.95)
    pallet(side * 13.2, 9.7)
# Columns, back wall with a window band, lamps
for y in (17.9, 31.2):
    for x in range(-38, 39, 19):
        box("wall", (x + 9.5, y, FLOOR + 4.5), (0.4, 0.4, 9))
        box("yellow", (x + 9.5, y, FLOOR + 0.6), (0.43, 0.43, 1.2))
box("wall", (0, 40, FLOOR + 5), (120, 0.4, 10))
for i in range(-14, 15):
    box("dusk", (i * 4, 39.75, FLOOR + 6.4), (3.6, 0.05, 1.8))
    box("dark", (i * 4 + 2, 39.7, FLOOR + 5), (0.25, 0.2, 10))
for y in (16, 23, 30, 37):
    for x in range(-27, 28, 9):
        box("tube", (x, y, 3.6), (5.5, 0.16, 0.08))
hall.build()

for y in (11, 18, 25, 32):
    for x in (-22, -7.5, 7.5, 22):
        lamp = bpy.data.lights.new("lamp", "AREA")
        lamp.shape, lamp.size, lamp.size_y, lamp.energy, lamp.color = "RECTANGLE", 7, 1.2, 340, linear("#eaf2ff")[:3]
        obj = bpy.data.objects.new("lamp", lamp)
        obj.location, obj.visible_camera = (x, y, 3.4), False
        scene.collection.objects.link(obj)

scene.world = bpy.data.worlds.new("world")
scene.world.use_nodes = True
scene.world.node_tree.nodes["Background"].inputs[0].default_value = linear("#0b1422")
scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.4

camera = bpy.data.cameras.new("eye")
camera.type, camera.clip_end = "PANO", 500
camera.panorama_type = "EQUIRECTANGULAR"
camera.longitude_min, camera.longitude_max = (math.radians(s * view["yaw"]) for s in (-1, 1))
camera.latitude_min, camera.latitude_max = (math.radians(p) for p in view["pitch"])
eye = bpy.data.objects.new("eye", camera)
eye.location, eye.rotation_euler = view["eye"], (math.pi / 2, 0, 0)
scene.collection.objects.link(eye)
scene.camera = eye

scene.render.engine = "CYCLES"
cycles = scene.cycles
cycles.device, cycles.samples, cycles.use_denoising = "CPU", samples, False
cycles.adaptive_threshold = 0.02
cycles.max_bounces, cycles.diffuse_bounces, cycles.glossy_bounces = 4, 2, 2
cycles.sample_clamp_indirect, cycles.blur_glossy = 2.5, 1.0
cycles.caustics_reflective = cycles.caustics_refractive = False
scene.render.threads_mode, scene.render.threads = "FIXED", threads
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = width, height, 100
scene.view_settings.view_transform, scene.view_settings.look, scene.view_settings.exposure = "Filmic", "High Contrast", 0.2

# Ubuntu's Blender on ARM has no denoiser, so the passes go through a small
# non-local means filter that respects colour, normal and depth edges.
bpy.context.view_layer.cycles.denoising_store_passes = True
scene.use_nodes = True
nodes, links = scene.node_tree.nodes, scene.node_tree.links
nodes.clear()
layers = nodes.new("CompositorNodeRLayers")
links.new(layers.outputs["Image"], nodes.new("CompositorNodeComposite").inputs[0])
files = nodes.new("CompositorNodeOutputFile")
files.base_path, files.format.file_format, files.format.color_depth = os.path.dirname(out), "OPEN_EXR", "32"
files.file_slots.clear()
stem = os.path.splitext(os.path.basename(out))[0]
PASSES = {"color": "Image", "albedo": "Denoising Albedo", "normal": "Denoising Normal", "depth": "Denoising Depth"}
for key, socket in PASSES.items():
    files.file_slots.new(f"{stem}_{key}_")
    links.new(layers.outputs[socket], files.inputs[-1])
bpy.ops.render.render()


def read(key):
    path = os.path.join(files.base_path, f"{stem}_{key}_{scene.frame_current:04d}.exr")
    image = bpy.data.images.load(path)
    if key != "color":
        image.colorspace_settings.name = "Non-Color"
    pixels = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(pixels)
    os.remove(path)
    return np.nan_to_num(pixels.reshape(height, width, 4)[..., :3])


def blur(x, r):
    for axis in (0, 1):
        q = np.cumsum(np.pad(x, [(r + 1, r) if i == axis else (0, 0) for i in (0, 1)], mode="edge"), axis=axis, dtype=np.float64)
        n = q.shape[axis]
        x = (np.take(q, range(2 * r + 1, n), axis) - np.take(q, range(0, n - 2 * r - 1), axis)) / (2 * r + 1)
    return x.astype(np.float32)


color, albedo, normal, depth = (read(k) for k in PASSES)
depth = depth[..., 0]
tint = np.clip(albedo, 0, 1) + 0.03
light = np.log1p(np.maximum(color, 0) / tint)
total, weight = light.copy(), np.ones((height, width), np.float32)
strength, reach = 0.34 * math.sqrt(64 / samples), 5
for dy in range(reach + 1):
    for dx in range(-reach, reach + 1):
        if dy == 0 and dx <= 0:
            continue
        near = lambda x: np.roll(x, (dy, dx), (0, 1))
        far = lambda x: np.roll(x, (-dy, -dx), (0, 1))
        cost = blur(((light - near(light)) ** 2).mean(-1), 2) / strength ** 2
        cost += ((albedo - near(albedo)) ** 2).sum(-1) / 0.006 + ((normal - near(normal)) ** 2).sum(-1) / 0.05
        cost += (np.abs(depth - near(depth)) / (depth * 0.02 + 0.02)) ** 2 * 0.5
        w = np.exp(-np.minimum(cost, 30))
        total += w[..., None] * near(light)
        back = far(w)
        total += back[..., None] * far(light)
        weight += w + back
clean = np.expm1(total / weight[..., None]) * tint
image = bpy.data.images.new("clean", width, height, float_buffer=True)
image.pixels.foreach_set(np.dstack([clean, np.ones((height, width), np.float32)]).astype(np.float32).ravel())
image.update()
scene.render.image_settings.file_format = "PNG"
image.save_render(out, scene=scene)
print("DONE", width, height)
