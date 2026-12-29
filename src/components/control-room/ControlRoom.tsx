"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle } from "lucide-react";
import AgentKeys from "@/src/components/control-room/AgentKeys";
import PromptPanel from "@/src/components/control-room/PromptPanel";
import SceneBoundary from "@/src/components/control-room/SceneBoundary";
import TaskScreen from "@/src/components/tasks/TaskScreen";
import { useMediaQuery } from "@/src/hooks/useMediaQuery";
import { useNow } from "@/src/hooks/useNow";
import { useScreenHeight } from "@/src/hooks/useScreenHeight";
import { useTasks } from "@/src/hooks/useTasks";
import type { LiveReply } from "@/src/lib/agentChat";
import type { Approval } from "@/src/lib/approvalEvents";
import { agentStatus } from "@/src/lib/agentStatus";
import { formatSpan } from "@/src/lib/schedule";
import { dialMarks, nextUp, timeOfDay } from "@/src/lib/taskDial";
import type { Frame } from "@/src/lib/stationLayout";
import type { Partner } from "@/src/lib/teamwork";
import type { Agent } from "@/src/types/agent";

const loading = (
  <div className="flex h-full items-center justify-center text-sm text-slate-500">
    Booting Control Room…
  </div>
);

// three.js touches window and WebGL, so the scene only ever renders in the browser.
const ControlRoomScene = dynamic(
  () => import("@/src/components/control-room/ControlRoomScene"),
  { ssr: false, loading: () => loading },
);

/** Written as one transform, so the browser can animate it without the main
    thread, which is busy with the 3D scene at that moment. */
const PANEL_REST = "translate(0px, 0%)";
const PANEL_AWAY = { sheet: "translate(0px, 100%)", side: "translate(24px, 0%)" };

interface ControlRoomProps {
  agents: Agent[];
  /** Agents in a talk, and with whom. */
  partners: Map<string, Partner | null>;
  approvals: Approval[];
  onDecided: (approvalId: string) => void;
  gatewayConnected: boolean;
  gatewayError: string | null;
  /** Counts what the Gateway reports about scheduled tasks. */
  taskEvents: number;
  replies: Map<string, LiveReply>;
  onAgentSaved: (agentId: string, updates: { soulMd?: string; memoryMd?: string }) => void;
  onAgentDelete: (agentId: string) => Promise<void>;
}

/** The room only turns red when the Gateway stays away, not while a page wakes up. */
const GRACE_MS = 6000;

function useOnline(connected: boolean) {
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLost(!connected), connected ? 0 : GRACE_MS);
    return () => clearTimeout(timer);
  }, [connected]);
  return connected || !lost;
}

export default function ControlRoom({
  agents,
  partners,
  approvals,
  onDecided,
  gatewayConnected,
  gatewayError,
  taskEvents,
  replies,
  onAgentSaved,
  onAgentDelete,
}: ControlRoomProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Unsent text survives closing the panel, one draft per agent.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // Look the agent up on every render so the panel follows live status updates.
  const selected = agents.find((a) => a.id === selectedId) ?? null;

  // Upright, the panel is a sheet that slides up from the bottom edge.
  const sheet = useMediaQuery("(max-width: 767px)");
  const still = useReducedMotion();
  const away = {
    opacity: sheet && !still ? 1 : 0,
    transform: still ? PANEL_REST : PANEL_AWAY[sheet ? "sheet" : "side"],
  };

  const names = Object.fromEntries(agents.map((a) => [a.id, a.name]));
  const statusText = (agent: Agent) => {
    if (agent.status === "waiting") return "Waiting for you";
    const partner = partners.get(agent.id);
    return agent.status === "collaborating" && partner
      ? `Talking to ${names[partner.id] ?? partner.id}`
      : agentStatus[agent.status].label;
  };

  const toggle = useCallback(
    (id: string) => setSelectedId((current) => (current === id ? null : id)),
    [],
  );
  const deselect = useCallback(() => setSelectedId(null), []);

  useScreenHeight();
  const online = useOnline(gatewayConnected);
  const list = useTasks(gatewayConnected, taskEvents);
  const [showTasks, setShowTasks] = useState(false);
  const now = useNow(30_000);
  const dial = useMemo(() => ({ marks: dialMarks(list.tasks ?? [], now), now: timeOfDay(now) }), [list.tasks, now]);
  const next = nextUp(list.tasks ?? [], now);
  const wait = next && formatSpan(next.at - now);
  // The dial is drawn in the room, the button on top of it follows along.
  const dialButton = useRef<HTMLButtonElement>(null);
  const moveDial = useCallback((x: number, y: number, radius: number) => {
    const button = dialButton.current;
    if (!button) return;
    const width = Math.max(48, Math.round(radius * 2));
    const transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-50%)`;
    if (button.style.transform !== transform) button.style.transform = transform;
    if (button.style.width !== `${width}px`) {
      button.style.width = `${width}px`;
      button.style.fontSize = `${Math.min(18, Math.max(13, radius / 4)).toFixed(1)}px`;
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !showTasks) deselect();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deselect, showTasks]);

  // The canvas fills the screen. The stage is the part no HUD element covers,
  // and the camera keeps the robots inside it.
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<Frame | null>(null);

  useEffect(() => {
    if (!root.current || !stage.current) return;
    const outer = root.current;
    const inner = stage.current;
    const measure = () => {
      const a = outer.getBoundingClientRect();
      const b = inner.getBoundingClientRect();
      setFrame({ x: b.left - a.left, y: b.top - a.top, width: b.width, height: b.height });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  return (
    <>
    <div ref={root} inert={showTasks} className="fixed inset-x-0 top-0 h-(--screen-height,100dvh) overflow-hidden bg-[#070d16] text-slate-100">
      <h1 className="sr-only">ZIMZ Control Room</h1>
      {/* The room shows it in the floor, this line says it for screen readers. */}
      <p role="status" className="sr-only">{online ? "Gateway connected" : "Gateway disconnected"}</p>
      <div className="absolute inset-0">
        {agents.length > 0 && frame && (
          <SceneBoundary>
            <ControlRoomScene
              agents={agents}
              partners={partners}
              selectedId={selected?.id ?? null}
              frame={frame}
              online={online}
              dial={dial}
              onDialMove={moveDial}
              paused={showTasks}
              onSelect={toggle}
              onDeselect={deselect}
            />
          </SceneBoundary>
        )}
      </div>

      {agents.length > 0 && (
        <button
          ref={dialButton}
          type="button"
          onClick={() => setShowTasks(true)}
          // Where it waits until the scene has placed it, and stays without WebGL
          style={{ transform: "translate(50vw, 62vh) translate(-50%, -50%)" }}
          aria-label={next ? `Tasks, next one in ${wait}: ${next.task.name}` : "Tasks"}
          className={`absolute left-0 top-0 flex min-h-12 flex-col items-center justify-center rounded-full text-cyan-50 transition-opacity focus-visible:outline-2 focus-visible:outline-cyan-300 ${
            selected ? "pointer-events-none opacity-0" : ""
          }`}
        >
          <span className="text-[0.85em] leading-none text-cyan-200/90">Tasks</span>
          {wait && (
            <span className="mt-1 whitespace-nowrap font-[family-name:var(--font-orbitron)] text-[1em] font-bold leading-none [text-shadow:0_0_10px_#04121b]">
              {wait}
            </span>
          )}
        </button>
      )}

      {/* HUD: lets clicks through to the robots, only its controls catch them. */}
      <div className="pointer-events-none absolute inset-0 flex flex-col pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]">
        {/* An empty room must never be mistaken for a healthy cluster with no agents. */}
        {gatewayError && (
          <div
            role="alert"
            className="pointer-events-auto mx-4 mb-2 mt-3 flex items-start gap-3 rounded-lg border border-rose-500/40 bg-[#1c0d17]/90 p-3 text-sm text-rose-200 sm:mx-6"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">
              <strong className="font-semibold">Gateway unreachable.</strong> What you see may be
              out of date. <span className="font-mono text-xs text-rose-300/90">{gatewayError}</span>
            </span>
          </div>
        )}

        <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
          <div ref={stage} className="min-h-0 min-w-0 flex-1">
            {agents.length === 0 && !gatewayError && (
              <p className="flex h-full items-center justify-center text-sm text-slate-400">
                No agents yet. Create one in OpenClaw and it takes a seat here.
              </p>
            )}
          </div>

          {/* popLayout: the closing panel frees its space at once, so the camera
              gets its final goal right away and not halfway through the move. */}
          <AnimatePresence mode="popLayout">
            {selected && (
              <motion.div
                key="prompt-panel"
                initial={away}
                animate={{ opacity: 1, transform: PANEL_REST }}
                exit={away}
                transition={sheet ? { duration: 0.36, ease: [0.32, 0.72, 0, 1] } : { duration: 0.22, ease: "easeOut" }}
                // The sheet has its full height from the start: the conversation
                // loads while it slides and must not change its size.
                className="pointer-events-auto z-10 flex h-[calc(var(--screen-height,100dvh)*0.54)] min-h-0 shrink-0 flex-col max-md:-mb-[env(safe-area-inset-bottom)] md:h-auto md:w-[340px] md:pr-6 md:pt-6 lg:w-[400px] short:py-3 short:pr-3"
              >
                <PromptPanel
                  key={selected.id}
                  agent={selected}
                  status={statusText(selected)}
                  names={names}
                  approvals={approvals.filter((a) => a.agentId === selected.id)}
                  onDecided={onDecided}
                  live={replies.get(selected.id)}
                  connected={gatewayConnected}
                  message={drafts[selected.id] ?? ""}
                  onMessageChange={(text) =>
                    setDrafts((current) => ({ ...current, [selected.id]: text }))
                  }
                  onSaved={onAgentSaved}
                  onDelete={onAgentDelete}
                  onClose={deselect}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* On a phone the open panel needs this space, tapping the robot closes it. */}
        <div className={selected ? "compact:hidden" : undefined}>
          <AgentKeys agents={agents} statusText={statusText} selectedId={selected?.id ?? null} onToggle={toggle} />
        </div>
      </div>
    </div>
    <AnimatePresence>
      {showTasks && <TaskScreen agents={agents} list={list} onClose={() => setShowTasks(false)} />}
    </AnimatePresence>
    </>
  );
}
