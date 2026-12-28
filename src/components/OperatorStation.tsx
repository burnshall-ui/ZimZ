"use client";
/* eslint-disable react-hooks/immutability -- the mixer and the Signal material
   are three.js objects that are driven imperatively every frame by design. */

import { Suspense, useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { AnimationMixer, Color, Mesh, MeshStandardMaterial, Vector3, LoopOnce, type AnimationAction } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { chairYaw, focusStep, ramp } from "@/src/lib/stationFocus";
import type { Agent, AgentStatus } from "@/src/types/agent";

const palette = {
  working: "#19ecab",
  collaborating: "#bb72ff",
  waiting: "#ffab21",
  idle: "#8497b2",
} satisfies Record<AgentStatus, string>;

type Props = {
  agent: Pick<Agent, "id" | "name" | "status">;
  onSelect?: (id: string) => void;
  paused?: boolean;
  selected?: boolean;
};

const modelPath = "/models/ZIMZ-Focus.glb";

// Put multiple instances inside the SAME Canvas. Only Signal is per instance.
export function OperatorStation({ agent, onSelect, paused = false, selected = false }: Props) {
  const { scene, animations } = useLoader(GLTFLoader, modelPath);
  const { root, mixer, signal } = useMemo(() => {
    const root = scene.clone(true);
    const mixer = new AnimationMixer(root);
    const signal = new MeshStandardMaterial({
      emissiveIntensity: 1.55, roughness: 0.26, metalness: 0.08,
    });
    root.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const local = (m: MeshStandardMaterial) => m.name === "Signal" ? signal : m;
      node.material = Array.isArray(node.material) ? node.material.map(local) : local(node.material);
    });
    return { root, mixer, signal };
  }, [scene]);

  const animation = useRef<{
    base: Record<AgentStatus, AnimationAction>;
    turn: AnimationAction;
    listen: AnimationAction;
    swivel: ReturnType<typeof root.getObjectByName>;
    cameraPoint: Vector3;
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
    animation.current = {
      base, turn, listen: action("listen"), swivel: root.getObjectByName("Swivel"),
      cameraPoint: new Vector3(), progress: 0,
      weights: { working: 0, idle: 0, waiting: 0, collaborating: 0 },
    };
    return () => {
      animation.current = null;
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    };
  }, [root, mixer, animations]);
  useEffect(() => () => {
    signal.dispose();
  }, [signal]);

  useEffect(() => {
    const tint = new Color(palette[agent.status]);
    signal.color.copy(tint);
    signal.emissive.copy(tint);
  }, [agent.status, signal]);

  useFrame(({ camera }, dt) => {
    const a = animation.current;
    if (!a) return;
    const still = paused || reduced.current;
    const elapsed = Math.min(dt, 0.08);
    a.progress = focusStep(a.progress, selected, elapsed, still);
    const facing = ramp(a.progress / 0.16);
    const listening = ramp((a.progress - 0.93) / 0.07);
    // Fade status changes even when the prompt panel is closed.
    const blend = still || mixer.time === 0 ? 1 : 1 - Math.exp(-elapsed * 17);
    for (const status of Object.keys(palette) as AgentStatus[]) {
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
    a.listen.setEffectiveWeight(listening);
    mixer.update(still ? 0 : elapsed);

    if (a.swivel) {
      camera.getWorldPosition(a.cameraPoint);
      root.worldToLocal(a.cameraPoint);
      a.swivel.rotation.set(0, chairYaw(a.cameraPoint.x, a.cameraPoint.z, a.progress), 0);
    }
    signal.emissiveIntensity = agent.status === "waiting" && !still
      ? 1.4 + 0.6 * Math.sin(mixer.time * Math.PI)
      : agent.status === "idle" ? 0.45 : 1.55;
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
      {selected && (
        <group position={[0, 0.081, -0.344]}>
          {[-1, 1].map((sign) => (
            <group key={sign}>
              <mesh position={[0.681 * sign, 0, 0]}>
                <boxGeometry args={[0.018, 0.006, 1.56]} />
                <meshBasicMaterial color={palette[agent.status]} toneMapped={false} />
              </mesh>
              <mesh position={[0, 0, sign * 0.775]}>
                <boxGeometry args={[1.37, 0.006, 0.018]} />
                <meshBasicMaterial color={palette[agent.status]} toneMapped={false} />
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
        style={{ padding: "12px 18px", color: palette[props.agent.status] }}>
        {props.agent.name} · {props.agent.status}
      </button>
    </section>
  );
}
