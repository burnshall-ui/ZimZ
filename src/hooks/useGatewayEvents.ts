"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import type { AgentStatus } from "@/src/types/agent";
import { applyChatEvent, chatEventStatus, type ChatMessage, type LiveReply } from "@/src/lib/agentChat";
import { parseApprovalEvent } from "@/src/lib/approvalEvents";
import { applyTeamEvent, confirmAnswer, partnersOf, possibleAnswer, type Talk } from "@/src/lib/teamwork";

// ──────────────────────────────────────────────
// Types for Gateway events
// ──────────────────────────────────────────────

interface GatewaySSEEvent {
  event: string;
  payload: unknown;
  seq?: number;
  stateVersion?: number;
  receivedAt: number;
}

interface ConnectionStatus {
  connected: boolean;
  hello?: unknown;
  ts: number;
}

interface AgentStatusUpdate {
  agentId: string;
  status: AgentStatus;
  task?: string;
  log?: string;
}

/** Which colleague asked in this run? The message can reach the history a moment later. */
async function findAsker(agent: string, run: string): Promise<string | undefined> {
  for (const delay of [0, 700, 1500]) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      const res = await fetch(`/api/agents/${encodeURIComponent(agent)}/messages`);
      const { messages } = (await res.json()) as { messages?: ChatMessage[] };
      const question = messages?.find((m) => m.role === "user" && m.runId === run);
      if (question) return question.from;
    } catch {
      // Try again. Without an answer the pair is just not shown.
    }
  }
  return undefined;
}

// ──────────────────────────────────────────────
// Hook: useGatewayEvents
// Connects to /api/events SSE and provides live updates
// ──────────────────────────────────────────────

export function useGatewayEvents() {
  const [gatewayConnected, setGatewayConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<GatewaySSEEvent | null>(null);
  const [agentUpdates, setAgentUpdates] = useState<Map<string, AgentStatusUpdate>>(
    new Map(),
  );
  // Latest reply per agent, for the conversation in the Control Room.
  const [replies, setReplies] = useState<Map<string, LiveReply>>(new Map());
  // Agents asking each other. The ref lets events build on each other within one tick.
  const [talks, setTalks] = useState<Talk[]>([]);
  const talksRef = useRef<Talk[]>([]);
  const updateTalks = useCallback((next: Talk[]) => {
    if (next === talksRef.current) return;
    talksRef.current = next;
    setTalks(next);
  }, []);
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectRef = useRef<() => void>(() => {});
  // Open approvals: approval id → agent id, so *.resolved finds its agent.
  const pendingApprovalsRef = useRef<Map<string, string>>(new Map());

  /** Parse agent-related events and derive status updates */
  const processGatewayEvent = useCallback((evt: GatewaySSEEvent) => {
    setLastEvent(evt);

    const payload = evt.payload as Record<string, unknown> | null;
    if (!payload) return;

    // Approvals carry the agent inside `request` and are resolved by id only,
    // so they are handled before the generic agentId lookup below.
    const approval = parseApprovalEvent(evt.event, payload);
    if (approval) {
      const time = new Date().toLocaleTimeString();
      let approvalUpdate: AgentStatusUpdate | null = null;
      if (approval.kind === "requested") {
        pendingApprovalsRef.current.set(approval.approvalId, approval.agentId);
        approvalUpdate = {
          agentId: approval.agentId,
          status: "waiting",
          task: approval.summary,
          log: `[${time}] approval requested`,
        };
      } else {
        const owner = pendingApprovalsRef.current.get(approval.approvalId);
        pendingApprovalsRef.current.delete(approval.approvalId);
        // The run continues (or stops) after the decision; lifecycle events
        // take it from there.
        if (owner) {
          approvalUpdate = {
            agentId: owner,
            status: "working",
            task: "Approval resolved",
            log: `[${time}] approval resolved`,
          };
        }
      }
      if (approvalUpdate) {
        const next = approvalUpdate;
        setAgentUpdates((prev) => new Map(prev).set(next.agentId, next));
      }
      return;
    }

    // agentId can be direct OR embedded in sessionKey ("agent:{agentId}:...")
    let agentId = (payload.agentId ?? payload.agent) as string | undefined;
    if (!agentId && typeof payload.sessionKey === "string") {
      const parts = payload.sessionKey.split(":");
      if (parts.length >= 2 && parts[0] === "agent") {
        agentId = parts[1];
      }
    }
    if (!agentId) return;

    if (evt.event === "agent") {
      const answer = possibleAnswer(talksRef.current, payload);
      updateTalks(applyTeamEvent(talksRef.current, payload));
      if (answer) {
        void findAsker(answer.agent, answer.run).then((from) => {
          if (from) updateTalks(confirmAnswer(talksRef.current, from, answer));
        });
      }
    }

    if (evt.event === "chat") {
      const id = agentId;
      setReplies((prev) => {
        const next = applyChatEvent(prev.get(id), payload);
        return next ? new Map(prev).set(next.agentId, next.reply) : prev;
      });
    }

    let update: AgentStatusUpdate | null = null;

    switch (evt.event) {
      case "agent": {
        const stream = payload.stream as string | undefined;
        const data = payload.data as Record<string, unknown> | undefined;

        if (stream === "lifecycle") {
          const phase = data?.phase as string | undefined;
          if (phase === "start") {
            update = { agentId, status: "working", task: "Running…", log: `[${new Date().toLocaleTimeString()}] lifecycle: start` };
          } else if (phase === "end" || phase === "error") {
            update = { agentId, status: "idle", log: `[${new Date().toLocaleTimeString()}] lifecycle: ${phase}` };
          }
        } else if (stream === "assistant") {
          const text = (data?.text ?? data?.delta) as string | undefined;
          update = {
            agentId,
            status: "working",
            task: text ? text.slice(0, 80) : "Working…",
            log: text ? `[${new Date().toLocaleTimeString()}] ${text.slice(0, 120)}` : undefined,
          };
        }
        break;
      }
      case "cron": {
        const action = payload.action as string | undefined;
        const sessionKey = payload.sessionKey as string | undefined;
        // For "finished" we have sessionKey, for "started" we use the agentId already extracted
        if (action === "started") {
          update = { agentId, status: "working", task: "Cron job running…", log: `[${new Date().toLocaleTimeString()}] cron: started` };
        } else if (action === "finished") {
          // Extract agentId from sessionKey if available for accuracy
          if (sessionKey) {
            const parts = sessionKey.split(":");
            if (parts.length >= 2 && parts[0] === "agent") agentId = parts[1];
          }
          update = { agentId, status: "idle", log: `[${new Date().toLocaleTimeString()}] cron: finished` };
        }
        break;
      }
      case "heartbeat": {
        update = {
          agentId,
          status: "working",
          task: "Heartbeat executed",
          log: `[${new Date().toLocaleTimeString()}] heartbeat: OK`,
        };
        break;
      }
      case "chat": {
        // The text itself arrives on the assistant stream above. What counts here
        // is the end: "final" comes after lifecycle end and must not wake the robot.
        const status = chatEventStatus(payload);
        if (status) {
          update = { agentId, status, task: status === "working" ? "Thinking…" : undefined };
        }
        break;
      }
    }

    if (update) {
      setAgentUpdates((prev) => {
        const next = new Map(prev);
        next.set(agentId!, update!);
        return next;
      });
    }
  }, [updateTalks]);

  /** Connect to the SSE endpoint */
  const connect = useCallback(() => {
    if (eventSourceRef.current) return;

    const es = new EventSource("/api/events");
    eventSourceRef.current = es;

    es.addEventListener("status", (e) => {
      try {
        const data = JSON.parse(e.data) as ConnectionStatus;
        setGatewayConnected(data.connected);
      } catch {
        // ignore parse errors
      }
    });

    es.addEventListener("gateway", (e) => {
      try {
        const evt = JSON.parse(e.data) as GatewaySSEEvent;
        processGatewayEvent(evt);
      } catch {
        // ignore parse errors
      }
    });

    es.addEventListener("error", (e) => {
      try {
        console.warn("[SSE] Error event:", e);
      } catch {
        // ignore
      }
    });

    es.onerror = () => {
      // EventSource auto-reconnects, but we track the state
      setGatewayConnected(false);
      // Events may be missed from here on. The history fills the gap on reconnect.
      setReplies(new Map());
      updateTalks([]);
      eventSourceRef.current = null;
      es.close();

      // Manual reconnect after 5s (use ref to avoid circular dependency)
      if (!reconnectTimerRef.current) {
        reconnectTimerRef.current = setTimeout(() => {
          reconnectTimerRef.current = null;
          connectRef.current();
        }, 5000);
      }
    };
  }, [processGatewayEvent, updateTalks]);

  useEffect(() => {
    // Keep the ref in sync with the latest connect callback
    connectRef.current = connect;
  }, [connect]);

  useEffect(() => {
    connect();

    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };
  }, [connect]);

  const partners = useMemo(() => partnersOf(talks), [talks]);

  /** Get the latest status update for a specific agent */
  const getAgentUpdate = useCallback(
    (agentId: string): AgentStatusUpdate | undefined => {
      return agentUpdates.get(agentId);
    },
    [agentUpdates],
  );

  return {
    gatewayConnected,
    lastEvent,
    agentUpdates,
    getAgentUpdate,
    replies,
    partners,
  };
}
