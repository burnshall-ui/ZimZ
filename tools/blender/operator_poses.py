"""Give the operator a proper listening pose, a talking gesture and a raised arm.

In the original clips the hands hang in the air above the thighs. This rewrites
"turn" and "listen" in the exported GLB, so the robot turns around, leans in and
rests its forearms on its thighs. It also adds the clip "talk": one hand on the
knee, the other one speaks. "raise" and "ask" are for an agent that needs the
operator: it lifts an arm like in school and keeps it up. Geometry, materials and all other clips stay byte
for byte the same. Run it again after every new export from Blender:

    blender -b --python-exit-code 1 -P tools/blender/operator_poses.py -- in.glb out.glb

Works on the raw file because the glTF importer would resample every clip.
Coordinates below are Blender's: x right, y forward (towards the desk), z up,
relative to the "Swivel" node.
"""

import json
import math
import struct
import sys

from mathutils import Matrix, Quaternion, Vector

LEAN = 19.0  # degrees the upper body leans in
TALK_LEAN = 11.0  # more upright while talking
RAISE_LEAN = 2.0  # straight up with the arm raised
LOOK = 0.95  # share of the lean the neck takes back, so the face stays on you
BREATH = 0.8  # degrees the lean moves with each breath while listening
MARK = "operatorPoses"

# Mirrored for the left arm: wrist, elbow direction, fingers, back of the hand.
LISTEN = {
    "L": dict(wrist=(0.066, 0.475, 0.724), pole=(0.62, -0.35, -1), fingers=(-0.52, 1, -0.30), back=(0.75, 0.25, 0.75), curl=-0.55),
    "R": dict(wrist=(0.066, 0.462, 0.744), pole=(0.62, -0.35, -1), fingers=(-0.60, 1, -0.34), back=(0.75, 0.25, 0.80), curl=-0.62),
}


def talk_arms(t):
    """Left hand rests on the knee, the right one draws an open, calm gesture."""
    beat = math.sin(2 * math.pi * t)
    accent = math.sin(4 * math.pi * t)
    return {
        "L": dict(wrist=(0.126, 0.322, 0.684), pole=(0.75, -0.6, -0.15), fingers=(-0.06, 1, -0.19), back=(0.08, 0.19, 1), curl=-0.15),
        "R": dict(
            wrist=(0.215 + 0.045 * beat, 0.425 + 0.02 * accent, 0.90 + 0.035 * accent),
            pole=(0.7, -0.5, -0.9),
            fingers=(-0.15 + 0.35 * beat, 1, 0.30 + 0.18 * accent),
            back=(0.85, -0.1, -0.55),
            curl=-0.16 - 0.10 * accent,
        ),
    }


KNEE = dict(wrist=(0.126, 0.322, 0.684), pole=(0.75, -0.6, -0.15), fingers=(-0.06, 1, -0.19), back=(0.08, 0.19, 1), curl=-0.15)


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def raised_arms(up, wave=0.0):
    """`up` goes from the listening pose (0) to the arm fully raised (1)."""
    start, top = LISTEN["R"], (0.285 + 0.055 * wave, 0.03, 1.475 - 0.012 * abs(wave))
    # In an arc past the outside of the shoulder, never through chest or face.
    outside = (0.50, 0.50, 1.02)
    wrist = mix(mix(start["wrist"], outside, up), mix(outside, top, up), up)
    return {
        "L": {k: (mix(LISTEN["L"][k], KNEE[k], up) if k != "curl" else LISTEN["L"][k] + (KNEE[k] - LISTEN["L"][k]) * up) for k in KNEE},
        "R": dict(
            wrist=wrist,
            pole=mix(start["pole"], (1, -0.25, 0.1), up),
            fingers=mix(start["fingers"], (0.10 + 0.30 * wave, 0.05, 1), up),
            back=mix(start["back"], (-0.6, -0.8, 0.05), up),
            curl=start["curl"] + (-0.06 - start["curl"]) * up,
        ),
    }


# Share of the turn in which the hands go from the keyboard to the knees. The
# chair rolls 25 cm back at the same time, so they never touch the desk.
REACH_START, REACH_END = 0.22, 0.98


def smooth(x):
    x = max(0.0, min(1.0, x))
    return x * x * x * (x * (6 * x - 15) + 10)


# ---- glTF buffer access ------------------------------------------------------


class Glb:
    def __init__(self, path):
        data = open(path, "rb").read()
        size = struct.unpack("<I", data[12:16])[0]
        self.json = json.loads(data[20 : 20 + size])
        self.bin = bytearray(data[20 + size + 8 :])
        self.names = [n.get("name") for n in self.json["nodes"]]

    def _layout(self, index):
        acc = self.json["accessors"][index]
        view = self.json["bufferViews"][acc["bufferView"]]
        width = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[acc["type"]]
        assert acc["componentType"] == 5126, "expected float data"
        start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        return acc, start, view.get("byteStride") or 4 * width, width

    def read(self, index):
        acc, start, stride, width = self._layout(index)
        return [struct.unpack_from(f"<{width}f", self.bin, start + k * stride) for k in range(acc["count"])]

    def write(self, index, rows):
        acc, start, stride, width = self._layout(index)
        assert len(rows) == acc["count"]
        for k, row in enumerate(rows):
            struct.pack_into(f"<{width}f", self.bin, start + k * stride, *row)
        if "min" in acc:
            acc["min"] = [min(r[i] for r in rows) for i in range(width)]
            acc["max"] = [max(r[i] for r in rows) for i in range(width)]

    def clip(self, name):
        anim = next(a for a in self.json["animations"] if a["name"] == name)
        tracks = {}
        for channel in anim["channels"]:
            sampler = anim["samplers"][channel["sampler"]]
            assert sampler.get("interpolation", "LINEAR") == "LINEAR"
            tracks[self.names[channel["target"]["node"]], channel["target"]["path"]] = sampler
        return tracks

    def append(self, rows):
        """Store new key values at the end of the file, returns the accessor."""
        width = len(rows[0])
        self.bin += b"\0" * (-len(self.bin) % 4)
        start = len(self.bin)
        for row in rows:
            self.bin += struct.pack(f"<{width}f", *row)
        self.json["buffers"][0]["byteLength"] = len(self.bin)
        self.json["bufferViews"].append({"buffer": 0, "byteOffset": start, "byteLength": len(self.bin) - start})
        view = len(self.json["bufferViews"]) - 1
        self.json["accessors"].append(
            {"bufferView": view, "componentType": 5126, "count": len(rows), "type": {3: "VEC3", 4: "VEC4"}[width]}
        )
        return len(self.json["accessors"]) - 1

    def copy_clip(self, source, name):
        """New clip that shares all data with `source` until it is written to."""
        clip = json.loads(json.dumps(next(a for a in self.json["animations"] if a["name"] == source)))
        clip["name"] = name
        self.json["animations"].append(clip)

    def save(self, path):
        head = json.dumps(self.json, separators=(",", ":"), ensure_ascii=False).encode()
        head += b" " * (-len(head) % 4)
        total = 12 + 8 + len(head) + 8 + len(self.bin)
        with open(path, "wb") as out:
            out.write(struct.pack("<4sII", b"glTF", 2, total))
            out.write(struct.pack("<I4s", len(head), b"JSON") + head)
            out.write(struct.pack("<I4s", len(self.bin), b"BIN\0") + self.bin)


to_vec = lambda t: Vector((t[0], -t[2], t[1]))
from_vec = lambda v: (v.x, v.z, -v.y)
to_quat = lambda q: Quaternion((q[3], q[0], -q[2], q[1]))
from_quat = lambda q: (q.x, q.z, -q.y, q.w)

# ---- Pose --------------------------------------------------------------------


def basis(along, normal):
    y = along.normalized()
    x = (normal - normal.dot(y) * y).normalized()
    return Matrix((x, y, x.cross(y))).transposed()


def hand_rotation(arm, mirror):
    fingers = mirror(arm["fingers"]).normalized()
    back = mirror(arm["back"])
    back = (back - back.dot(fingers) * fingers).normalized()
    return Matrix((fingers.cross(back), fingers, back)).transposed().to_quaternion()


def pose(base, reach, lean, arms=LISTEN, nod=0.0):
    """Original pose of one frame, blended towards the pose given by `arms`."""
    result = {}
    tilt = Matrix.Rotation(-math.radians(lean * reach), 3, "X")
    pivot = base["Torso"][0]
    result["Torso"] = (pivot, tilt.to_quaternion() @ base["Torso"][1])
    neck = Matrix.Rotation(math.radians(lean * LOOK * reach - nod), 3, "X").to_quaternion()
    result["Head"] = (base["Head"][0], neck @ base["Head"][1])

    for side, sign in (("L", -1), ("R", 1)):
        arm = arms[side]
        mirror = lambda v: Vector((v[0] * sign, v[1], v[2]))
        shoulder0, elbow0, wrist0 = (base[n + side][0] for n in ("Upper", "Fore", "Hand"))
        upper, fore = (elbow0 - shoulder0).length, (wrist0 - elbow0).length
        shoulder = pivot + tilt @ (shoulder0 - pivot)

        # Two-bone IK: wrist and elbow direction glide, the bone lengths stay.
        wrist = wrist0.lerp(mirror(arm["wrist"]), reach)
        pole0 = (elbow0 - (shoulder0 + wrist0) / 2).normalized()
        pole = pole0.lerp(mirror(arm["pole"]).normalized(), reach)
        hand = base["Hand" + side][1].slerp(hand_rotation(arm, mirror), reach)
        path = wrist - shoulder
        length = min(path.length, (upper + fore) * 0.995)
        axis = path.normalized()
        wrist = shoulder + axis * length
        pole = (pole - pole.dot(axis) * axis).normalized()
        along = (upper**2 + length**2 - fore**2) / (2 * length)
        elbow = shoulder + axis * along + pole * math.sqrt(max(0.0, upper**2 - along**2))

        hinge0 = (elbow0 - shoulder0).cross(wrist0 - elbow0)
        hinge = (elbow - shoulder).cross(wrist - elbow)
        for name, at, old, new in (
            ("Upper" + side, shoulder, elbow0 - shoulder0, elbow - shoulder),
            ("Fore" + side, elbow, wrist0 - elbow0, wrist - elbow),
        ):
            turn = basis(new, hinge) @ basis(old, hinge0).transposed()
            result[name] = (at, turn.to_quaternion() @ base[name][1])

        result["Hand" + side] = (wrist, hand)
        for k in range(4):
            key = f"Key{side}{k}"
            curl = Quaternion((1, 0, 0), arm["curl"])
            result[key] = (base[key][0], base[key][1].slerp(curl, reach))
    return result


# ---- Rewrite the two clips ---------------------------------------------------


def rewrite(glb, clip, frame_at, own_data=False):
    """`frame_at(share, base)` gives the new pose. `own_data` keeps shared keys untouched."""
    tracks = glb.clip(clip)
    movable = ["Torso", "Head"] + [p + s for p in ("Upper", "Fore", "Hand") for s in "LR"]
    movable += [f"Key{s}{k}" for s in "LR" for k in range(4)]
    times = [t[0] for t in glb.read(tracks["Torso", "rotation"]["input"])]
    source = {}
    for name in movable:
        node = glb.json["nodes"][glb.names.index(name)]
        for path, rest in (("translation", (0, 0, 0)), ("rotation", (0, 0, 0, 1))):
            track = tracks.get((name, path))
            rows = glb.read(track["output"]) if track else [tuple(node.get(path, rest))] * len(times)
            assert len(rows) == len(times), f"{clip}/{name}: keys do not line up"
            source[name, path] = rows

    frames = []
    for k, time in enumerate(times):
        base = {n: (to_vec(source[n, "translation"][k]), to_quat(source[n, "rotation"][k])) for n in movable}
        share = time / times[-1]
        frames.append(frame_at(share, base))

    def store(track, rows):
        if own_data:
            track["output"] = glb.append(rows)
        else:
            glb.write(track["output"], rows)

    for name in movable:
        moved = max((f[name][0] - to_vec(source[name, "translation"][k])).length for k, f in enumerate(frames))
        if (name, "translation") in tracks:
            store(tracks[name, "translation"], [from_vec(f[name][0]) for f in frames])
        else:
            assert moved < 1e-5, f"{clip}/{name} has to move but has no position track"
        assert (name, "rotation") in tracks, f"{clip}/{name} has no rotation track"
        rows, last = [], None
        for f in frames:
            q = f[name][1].normalized()
            if last and q.dot(last) < 0:
                q = -q  # keep the short way between two keys
            rows.append(from_quat(q))
            last = q
        store(tracks[name, "rotation"], rows)


def main():
    source, target = sys.argv[sys.argv.index("--") + 1 :]
    glb = Glb(source)
    extras = glb.json["asset"].setdefault("extras", {})
    if extras.get(MARK) or extras.get("listenPose"):
        raise SystemExit("This file already has the new poses. Start from the original export.")
    outputs = [
        {s["output"] for s in glb.clip(c).values()} for c in ("turn", "listen", "working", "collaborating", "waiting", "idle")
    ]
    assert not (outputs[0] | outputs[1]) & set().union(*outputs[2:]), "clips share data"
    reach = lambda t: smooth((t - REACH_START) / (REACH_END - REACH_START))
    breath = lambda t: BREATH * math.sin(2 * math.pi * t)
    # Before "listen" changes, because the new clip starts from its original keys.
    for name in ("talk", "raise", "ask"):
        glb.copy_clip("listen", name)
    nod = lambda t: 2.0 * math.sin(4 * math.pi * t)
    rewrite(glb, "talk", lambda t, base: pose(base, 1.0, TALK_LEAN + breath(t), talk_arms(t), nod(t)), own_data=True)
    # The parts of an arm are not linked in the model. Fading from the knee to
    # above the head would squash it, so the way up is a clip of its own.
    upright = lambda t: LEAN + (RAISE_LEAN - LEAN) * smooth(t)
    first = {}  # both clips use one frame of the original, so they join exactly
    still = lambda base: first.setdefault("base", base)
    rewrite(glb, "raise", lambda t, base: pose(still(base), 1.0, upright(t), raised_arms(smooth(t))), own_data=True)
    # Two small waves in the middle of the loop, calm at both ends.
    wave = lambda t: math.sin(math.pi * t) ** 2 * math.sin(6 * math.pi * t)
    rewrite(glb, "ask", lambda t, base: pose(still(base), 1.0, RAISE_LEAN + 0.6 * math.sin(2 * math.pi * t), raised_arms(1.0, wave(t))), own_data=True)
    rewrite(glb, "turn", lambda t, base: pose(base, reach(t), LEAN))
    # One calm breath per loop. Starts at 0, where "turn" hands over.
    rewrite(glb, "listen", lambda t, base: pose(base, 1.0, LEAN + breath(t)))
    extras[MARK] = 3
    glb.save(target)
    print("written", target)


main()
