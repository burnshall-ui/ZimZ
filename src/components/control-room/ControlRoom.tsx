"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle } from "lucide-react";
import AgentKeys from "@/src/components/control-room/AgentKeys";
import PromptPanel from "@/src/components/control-room/PromptPanel";
import SceneBoundary from "@/src/components/control-room/SceneBoundary";
import ViewTabs, { type ViewMode } from "@/src/components/ViewTabs";
import { useMediaQuery } from "@/src/hooks/useMediaQuery";
import type { LiveReply } from "@/src/lib/agentChat";
import type { Approval } from "@/src/lib/approvalEvents";
import { agentStatus } from "@/src/lib/agentStatus";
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
  replies: Map<string, LiveReply>;
  onViewChange: (view: ViewMode) => void;
}

export default function ControlRoom({
  agents,
  partners,
  approvals,
  onDecided,
  gatewayConnected,
  gatewayError,
  replies,
  onViewChange,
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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") deselect();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deselect]);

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
    <div ref={root} className="fixed inset-0 h-dvh overflow-hidden bg-[#070d16] text-slate-100">
      <div className="absolute inset-0">
        {agents.length > 0 && frame && (
          <SceneBoundary onLeave={() => onViewChange("grid")}>
            <ControlRoomScene
              agents={agents}
              partners={partners}
              selectedId={selected?.id ?? null}
              frame={frame}
              onSelect={toggle}
              onDeselect={deselect}
            />
          </SceneBoundary>
        )}
      </div>

      {/* Shade across the whole width, keeps the name readable in front of the hall. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[calc(env(safe-area-inset-top)+5.5rem)] bg-linear-to-b from-[#070d16]/90 via-[#070d16]/55 to-transparent" />

      {/* HUD: lets clicks through to the robots, only its controls catch them. */}
      <div className="pointer-events-none absolute inset-0 flex flex-col pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]">
        {/* On its side a phone has no height to spare: the open panel gets the
            full height and the space of the tabs, closing it brings them back. */}
        <header
          className={`flex items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 ${
            selected ? "short:absolute short:left-0 short:right-0" : ""
          }`}
        >
          <div>
            <h1 className="font-[family-name:var(--font-orbitron)] text-xl font-black leading-none tracking-[0.15em] text-cyan-200 sm:text-2xl">
              ZIMZ
            </h1>
            <p
              className={`mt-1.5 text-xs ${gatewayConnected ? "text-slate-400" : "font-medium text-rose-300"}`}
            >
              {gatewayConnected ? "Gateway connected" : "Gateway disconnected"}
            </p>
          </div>
          <div className={`pointer-events-auto ${selected ? "short:hidden" : ""}`}>
            <ViewTabs value="control" onChange={onViewChange} />
          </div>
        </header>

        {/* An empty room must never be mistaken for a healthy cluster with no agents. */}
        {gatewayError && (
          <div
            role="alert"
            className="pointer-events-auto mx-4 mb-2 flex items-start gap-3 rounded-lg border border-rose-500/40 bg-[#1c0d17]/90 p-3 text-sm text-rose-200 sm:mx-6"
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
                className="pointer-events-auto z-10 flex h-[54dvh] min-h-0 shrink-0 flex-col md:h-auto md:w-[340px] md:pr-6 lg:w-[400px] short:py-3 short:pr-3"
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
  );
}
