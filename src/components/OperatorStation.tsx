"use client";
/* eslint-disable react-hooks/immutability -- the mixer and the Signal material
   are three.js objects that are driven imperatively every frame by design. */

import { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { AdditiveBlending, AnimationMixer, CanvasTexture, Color, MeshBasicMaterial, MeshStandardMaterial, SRGBColorSpace, Vector3, LoopOnce, type AnimationAction, type Object3D } from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { chairShare, chairTarget, focusStep, isSpeaking, nearestTurn, raiseStep, ramp } from "@/src/lib/stationFocus";
import { agentStatus } from "@/src/lib/agentStatus";
import { createOperator, mergeOperator, type OperatorModel } from "@/src/lib/operatorModel";
import { STATION_BOUNDS } from "@/src/lib/stationLayout";
import { statusLight } from "@/src/lib/statusLight";
import type { Agent, AgentStatus } from "@/src/types/agent";

type Props = {
  agent: Pick<Agent, "id" | "name" | "status">;
  onSelect?: (id: string) => void;
  paused?: boolean;
  selected?: boolean;
  /** Seat of the colleague this agent is talking to, in world coordinates. */
  talksTo?: [number, number, number];
  role?: "asks" | "answers";
};

const modelPath = "/models/ZIMZ-Focus.glb";

// Top of the platform the station stands on: size, centre and height.
const PLATFORM = { width: 1.37, depth: 1.55, z: -0.344, y: 0.085 };

let poolTexture: CanvasTexture | null = null;

/** Light on the platform, spreading from the chair base. Shared by all stations. */
function lightPool() {
  if (poolTexture) return poolTexture;
  const canvas = document.createElement("canvas");
  const scale = 256 / PLATFORM.depth;
  canvas.width = Math.round(PLATFORM.width * scale);
  canvas.height = 256;
  const c = canvas.getContext("2d")!;
  // The chair stands at the station origin, not in the middle of the platform.
  c.translate(canvas.width / 2, canvas.height / 2 - PLATFORM.z * scale);
  const light = c.createRadialGradient(0, 0, 0.2 * scale, 0, 0, 0.85 * scale);
  light.addColorStop(0, "#ffffff");
  light.addColorStop(0.18, "#ffffffb0");
  light.addColorStop(0.5, "#ffffff40");
  light.addColorStop(1, "#ffffff00");
  c.fillStyle = light;
  c.fillRect(-canvas.width, -canvas.height, 2 * canvas.width, 2 * canvas.height);
  poolTexture = new CanvasTexture(canvas);
  poolTexture.colorSpace = SRGBColorSpace;
  return poolTexture;
}

const models = new WeakMap<Object3D, OperatorModel>();

/** The merged model, built once and shared by all stations. */
function operatorModel({ scene, animations }: Pick<GLTF, "scene" | "animations">) {
  let model = models.get(scene);
  if (!model) models.set(scene, (model = mergeOperator(scene, animations)));
  return model;
}

// Clicks only test this box, not the thousands of triangles inside.
const { min, max } = STATION_BOUNDS;
const HIT_SIZE = max.map((k, i) => k - min[i]) as [number, number, number];
const HIT_CENTRE = max.map((k, i) => (k + min[i]) / 2) as [number, number, number];

// Put multiple instances inside the SAME Canvas. Only the status light is per instance.
export function OperatorStation({ agent, onSelect, paused = false, selected = false, talksTo, role }: Props) {
  const { scene, animations } = useLoader(GLTFLoader, modelPath);
  const { root, skeleton, mixer, signal, pool } = useMemo(() => {
    const model = operatorModel({ scene, animations });
    // Tone mapping bleaches bright colors towards white, which made green and
    // grey look the same. Without it the light has the exact status color.
    const signal = new MeshStandardMaterial({
      roughness: 0.26, metalness: 0.08, toneMapped: false,
    });
    const pool = new MeshBasicMaterial({
      map: lightPool().clone(), transparent: true, blending: AdditiveBlending,
      depthWrite: false, toneMapped: false,
    });
    const { root, skeleton } = createOperator(
      model,
      model.materials.map((m) => (m.name === "Signal" ? signal : m)),
    );
    return { root, skeleton, mixer: new AnimationMixer(root), signal, pool };
  }, [scene, animations]);

  const animation = useRef<{
    base: Record<AgentStatus, AnimationAction>;
    turn: AnimationAction;
    listen: AnimationAction;
    talk: AnimationAction;
    raise: AnimationAction;
    ask: AnimationAction;
    swivel: ReturnType<typeof root.getObjectByName>;
    lookAt: Vector3;
    /** Chair angle towards the camera or the colleague, glides between them. */
    aim: number;
    /** 0 listens, 1 speaks. */
    speech: number;
    talkSeconds: number;
    /** 0 hands down, 1 arm fully raised. */
    raised: number;
    progress: number;
    weights: Record<AgentStatus, number>;
  } | null>(null);
  const reduced = useRef(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { reduced.current = media.matches };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const action = (name: string) => {
      const clip = animations.find((item) => item.name === name);
      if (!clip) throw new Error("Missing ZIMZ-Focus clip: " + name);
      return mixer.clipAction(clip).setEffectiveWeight(0).play();
    };
    const turn = action("turn").setLoop(LoopOnce, 1);
    turn.clampWhenFinished = true;
    turn.paused = true;
    const base = {
      working: action("working"),
      waiting: action("waiting"),
      idle: action("idle"),
      collaborating: action("collaborating"),
    };
    // Like "turn", its time follows the arm and not the clock.
    const raise = action("raise").setLoop(LoopOnce, 1);
    raise.clampWhenFinished = true;
    raise.paused = true;
    animation.current = {
      base, turn, listen: action("listen"), talk: action("talk"),
      raise, ask: action("ask"), swivel: root.getObjectByName("Swivel"),
      lookAt: new Vector3(), aim: 0, speech: 0, talkSeconds: 0, raised: 0, progress: 0,
      weights: { working: 0, idle: 0, waiting: 0, collaborating: 0 },
    };
    return () => {
      animation.current = null;
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    };
  }, [root, mixer, animations]);
  useEffect(() => () => {
    skeleton.dispose();
    signal.dispose();
    pool.map?.dispose();
    pool.dispose();
  }, [skeleton, signal, pool]);

  useEffect(() => {
    const tint = new Color(agentStatus[agent.status].color);
    // Little of the color reflects room light, otherwise it washes out again.
    signal.color.copy(tint).multiplyScalar(0.15);
    signal.emissive.copy(tint);
    pool.color.copy(tint);
  }, [agent.status, signal, pool]);

  useFrame(({ camera }, dt) => {
    const a = animation.current;
    if (!a) return;
    const still = paused || reduced.current;
    const elapsed = Math.min(dt, 0.08);
    // The operator in front of the screen comes first, then the colleague.
    // Waiting for a decision beats both: it turns to you on its own, raises an
    // arm and stays like that until you have answered.
    const asking = agent.status === "waiting";
    const talking = !selected && !asking && talksTo !== undefined;
    const engaged = selected || asking || talking || a.raised > 0;
    a.progress = focusStep(a.progress, engaged, elapsed, still);
    a.raised = raiseStep(a.raised, asking && a.progress === 1, elapsed, still);
    const facing = ramp(a.progress / 0.16);
    const listening = ramp((a.progress - 0.93) / 0.07);
    // Fade status changes even when the prompt panel is closed.
    const blend = still || mixer.time === 0 ? 1 : 1 - Math.exp(-elapsed * 17);
    for (const status of Object.keys(agentStatus) as AgentStatus[]) {
      const base = a.base[status];
      const target = agent.status === status ? 1 : 0;
      const weight = a.weights[status] + (target - a.weights[status]) * blend;
      a.weights[status] = Math.abs(weight - target) < 0.0001 ? target : weight;
      base.enabled = a.weights[status] > 0 && facing < 1;
      base.setEffectiveWeight(a.weights[status] * (1 - facing));
      if (still && target) base.time = 1.4;
    }
    a.turn.enabled = facing > 0 && listening < 1;
    a.turn.time = a.turn.getClip().duration * a.progress;
    a.turn.setEffectiveWeight(facing - listening);
    a.listen.enabled = listening > 0;
    if (!a.listen.enabled || still) a.listen.time = 0;
    a.talkSeconds = talksTo ? a.talkSeconds + elapsed : 0;
    const speaks = talking && role !== undefined && isSpeaking(role, a.talkSeconds);
    a.speech += ((speaks ? 1 : 0) - a.speech) * (still ? 1 : 1 - Math.exp(-elapsed * 5));
    // Clips join exactly at both ends, the short fades only hide the breathing.
    const lifted = ramp(a.raised / 0.12);
    const held = ramp((a.raised - 0.94) / 0.06);
    const seated = listening * (1 - lifted);
    a.raise.enabled = lifted > 0 && held < 1;
    a.raise.time = a.raise.getClip().duration * a.raised;
    a.raise.setEffectiveWeight(listening * lifted * (1 - held));
    a.ask.enabled = held > 0;
    if (!a.ask.enabled || still) a.ask.time = 0;
    a.ask.setEffectiveWeight(listening * lifted * held);
    a.listen.setEffectiveWeight(seated * (1 - a.speech));
    a.talk.enabled = listening > 0 && a.speech > 0.001;
    if (!a.talk.enabled || still) a.talk.time = 0;
    a.talk.setEffectiveWeight(seated * a.speech);
    mixer.update(still ? 0 : elapsed);

    if (a.swivel) {
      if (talking) a.lookAt.set(...talksTo);
      else camera.getWorldPosition(a.lookAt);
      root.worldToLocal(a.lookAt);
      // While turning back keep the last direction, the talk may be over already.
      if (selected || asking || talking) {
        const target = chairTarget(a.lookAt.x, a.lookAt.z);
        if (a.progress < 0.2) a.aim = talking ? nearestTurn(target, 0) : target;
        else a.aim += (nearestTurn(target, a.aim) - a.aim) * (still ? 1 : 1 - Math.exp(-elapsed * 4));
      }
      a.swivel.rotation.set(0, a.aim * chairShare(a.progress), 0);
      // The chair rolls back from the desk while it turns. Its light goes along,
      // but never leaves the platform, so the picture moves and not the plane.
      if (pool.map) pool.map.offset.y = a.swivel.position.z / PLATFORM.depth;
    }
    const light = statusLight(agent.status, mixer.time, still);
    signal.emissiveIntensity = light.lamp;
    pool.opacity = light.pool;
  });

  return (
    <group
      onClick={(event) => {
        event.stopPropagation();
        onSelect?.(agent.id);
      }}
      onPointerOver={(event) => {
        if (!onSelect) return;
        event.stopPropagation();
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={() => {
        document.body.style.cursor = "";
      }}
    >
      <primitive object={root} dispose={null} />
      <mesh visible={false} position={HIT_CENTRE}>
        <boxGeometry args={HIT_SIZE} />
      </mesh>
      <mesh material={pool} position={[0, PLATFORM.y, PLATFORM.z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[PLATFORM.width, PLATFORM.depth]} />
      </mesh>
      {selected && (
        <group position={[0, 0.081, -0.344]}>
          {[-1, 1].map((sign) => (
            <group key={sign}>
              <mesh position={[0.681 * sign, 0, 0]}>
                <boxGeometry args={[0.018, 0.006, 1.56]} />
                <meshBasicMaterial color={agentStatus[agent.status].color} toneMapped={false} />
              </mesh>
              <mesh position={[0, 0, sign * 0.775]}>
                <boxGeometry args={[1.37, 0.006, 0.018]} />
                <meshBasicMaterial color={agentStatus[agent.status].color} toneMapped={false} />
              </mesh>
            </group>
          ))}
        </group>
      )}
    </group>
  );
}

// Single-station preview. Use in a client component. The button also works with a keyboard.
export default function OperatorPreview(props: Props) {
  return (
    <section style={{ width: "100%", background: "#0c141e", color: "#eaf2ff" }}>
      <div style={{ height: "clamp(280px, 55vh, 560px)" }}>
        <Canvas
          dpr={[1, 1.5]}
          camera={{ position: [1.72, 1.86, 1.89], fov: 40, near: 0.05, far: 30 }}
          onCreated={({ camera }) => camera.lookAt(0, 0.72, -0.32)}
          fallback={<p>Für die 3D-Ansicht wird WebGL benötigt.</p>}
        >
          <hemisphereLight args={["#d2eaff", "#7d8590", 1.35]} />
          <directionalLight position={[2, 4, 3]} intensity={2.2} />
          <directionalLight position={[-3, 1, -2]} color="#77bcff" intensity={2.4} />
          <directionalLight position={[2, 2, -3]} color="#ffad6e" intensity={1.8} />
          <Suspense fallback={null}><OperatorStation {...props} /></Suspense>
        </Canvas>
      </div>
      <button type="button" disabled={!props.onSelect}
        onClick={() => props.onSelect?.(props.agent.id)}
        style={{ padding: "12px 18px", color: agentStatus[props.agent.status].color }}>
        {props.agent.name} · {props.agent.status}
      </button>
    </section>
  );
}
