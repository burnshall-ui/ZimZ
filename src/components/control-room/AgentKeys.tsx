"use client";

import { agentStatus } from "@/src/lib/agentStatus";
import type { Agent } from "@/src/types/agent";

interface AgentKeysProps {
  agents: Agent[];
  statusText: (agent: Agent) => string;
  selectedId: string | null;
  onToggle: (agentId: string) => void;
}

/**
 * One key per agent, in seating order, with a status light like on a machine
 * operator panel. Also the way to reach the robots by keyboard, the canvas
 * itself cannot take focus.
 */
export default function AgentKeys({ agents, statusText, selectedId, onToggle }: AgentKeysProps) {
  if (agents.length === 0) return null;
  return (
    <nav aria-label="Agents" className="flex overflow-x-auto px-4 pb-4 pt-3 sm:px-6 sm:pb-6 short:pb-1 short:pt-1">
      <ul className="pointer-events-auto mx-auto flex gap-1.5">
        {agents.map((agent) => {
          const { color } = agentStatus[agent.status];
          const pressed = agent.id === selectedId;
          return (
            <li key={agent.id}>
              <button
                type="button"
                aria-pressed={pressed}
                onClick={() => onToggle(agent.id)}
                className={`block min-w-28 max-w-44 overflow-hidden rounded-md border text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300 ${
                  pressed
                    ? "border-slate-400/70 bg-slate-700/90"
                    : "border-slate-700/80 bg-slate-900/85 hover:bg-slate-800/90"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`block h-1 ${agent.status === "waiting" ? "motion-safe:animate-pulse" : ""}`}
                  style={{
                    backgroundColor: color,
                    boxShadow: agent.status === "idle" ? undefined : `0 0 12px ${color}`,
                  }}
                />
                <span className="block px-3 pb-2 pt-1.5">
                  <span className="block truncate text-sm font-medium text-slate-100">
                    {agent.name}
                  </span>
                  <span className="block truncate text-xs text-slate-400">{statusText(agent)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
