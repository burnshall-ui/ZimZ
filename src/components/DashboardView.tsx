"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import ControlRoom from "@/src/components/control-room/ControlRoom";
import { useGatewayEvents } from "@/src/hooks/useGatewayEvents";
import { withApprovals } from "@/src/lib/approvalEvents";
import { withTeamwork } from "@/src/lib/teamwork";
import type { Agent } from "@/src/types/agent";

// ──────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────

interface DashboardViewProps {
  agents: Agent[];
}

// ──────────────────────────────────────────────
// Main component
// ──────────────────────────────────────────────

export default function DashboardView({ agents: initialAgents }: DashboardViewProps) {
  const [agents, setAgents] = useState<Agent[]>(initialAgents);
  const [gatewayError, setGatewayError] = useState<string | null>(null);

  // Live Gateway events
  const { gatewayConnected, getAgentUpdate, replies, partners, approvals, dropApproval, taskEvents } =
    useGatewayEvents();

  // Track which updates have already been applied to avoid duplicate logs
  const appliedUpdatesRef = useRef<Record<string, unknown>>({});

  // ── Apply live status updates to agents ────
  useEffect(() => {
    setAgents((prev) =>
      prev.map((agent) => {
        const update = getAgentUpdate(agent.id);
        if (!update) return agent;

        const isNew = appliedUpdatesRef.current[agent.id] !== update;
        const updatedAgent = { ...agent };
        if (update.status) updatedAgent.status = update.status;
        if (update.task) updatedAgent.currentTask = update.task;
        if (update.log && isNew) {
          updatedAgent.logs = [...agent.logs.slice(-49), update.log];
        }
        if (isNew) appliedUpdatesRef.current[agent.id] = update;
        return updatedAgent;
      }),
    );
  }, [getAgentUpdate]);

  // ── Periodic agent list refresh (every 30s) ────
  useEffect(() => {
    const refresh = async () => {
      try {
        const res = await fetch("/api/agents");
        const data = await res.json().catch(() => ({}));

        // The route answers 502 when the Gateway is unreachable. Surfacing that
        // matters: swallowing it made an outage look like an empty cluster.
        if (!res.ok || data.error) {
          setGatewayError(data.error ?? `Gateway request failed (${res.status})`);
          return;
        }
        setGatewayError(null);

        if (data.agents && Array.isArray(data.agents)) {
          setAgents((prev) => {
            // Merge: keep live status from existing agents
            const existingById: Record<string, Agent> = {};
            for (const a of prev) existingById[a.id] = a;
            return data.agents.map((fresh: Agent) => {
              const existing = existingById[fresh.id];
              if (existing) {
                return {
                  ...fresh,
                  status: existing.status,
                  currentTask: existing.currentTask,
                  logs: existing.logs,
                };
              }
              return fresh;
            });
          });
        }
      } catch {
        setGatewayError("Could not reach the ZimZ server");
      }
    };

    // Run once immediately so a broken Gateway shows up on load rather than
    // after the first 30s tick.
    refresh();
    const interval = setInterval(refresh, 30_000);
    return () => clearInterval(interval);
  }, []);

  // ── Save agent workspace files ────────────────
  const handleSaveAgent = useCallback(
    (agentId: string, updates: { soulMd?: string; memoryMd?: string }) => {
      setAgents((prev) =>
        prev.map((a) =>
          a.id === agentId ? { ...a, ...updates } : a,
        ),
      );
    },
    [],
  );

  // ── Delete agent via Gateway RPC ─────────────
  const handleDeleteAgent = useCallback(async (agentId: string) => {
    const response = await fetch(`/api/agents/${encodeURIComponent(agentId)}`, { method: "DELETE" });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.error) throw new Error(result.error ?? "Failed to delete agent");
    setAgents((prev) => prev.filter((a) => a.id !== agentId));
  }, []);

  return (
    <ControlRoom
      agents={withApprovals(withTeamwork(agents, partners), approvals)}
      partners={partners}
      approvals={approvals}
      onDecided={dropApproval}
      gatewayConnected={gatewayConnected}
      gatewayError={gatewayError}
      taskEvents={taskEvents}
      replies={replies}
      onAgentSaved={handleSaveAgent}
      onAgentDelete={handleDeleteAgent}
    />
  );
}
