"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import type { AgentStatus } from "@/src/types/agent";
import { applyChatEvent, chatEventStatus, type ChatMessage, type LiveReply } from "@/src/lib/agentChat";
import { parseApprovalEvent, type Approval } from "@/src/lib/approvalEvents";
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
  /** Left out when an event says nothing about it. */
  status?: AgentStatus;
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
  // Counts up whenever a scheduled task starts, ends or is changed, by anyone.
  const [taskEvents, setTaskEvents] = useState(0);
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectRef = useRef<() => void>(() => {});
  // What waits for a decision. Settled ids are kept, so a slower list request
  // cannot bring back something that has been answered in the meantime.
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const settledRef = useRef<Set<string>>(new Set());
  const addApprovals = useCallback((incoming: Approval[]) => {
    setApprovals((prev) => {
      const fresh = incoming.filter(
        (a) => !settledRef.current.has(a.id) && !prev.some((known) => known.id === a.id),
      );
      return fresh.length > 0 ? [...prev, ...fresh] : prev;
    });
  }, []);
  const dropApproval = useCallback((id: string) => {
    settledRef.current.add(id);
    setApprovals((prev) => (prev.some((a) => a.id === id) ? prev.filter((a) => a.id !== id) : prev));
  }, []);
  const loadApprovals = useCallback(async () => {
    try {
      const res = await fetch("/api/approvals");
      const data = (await res.json()) as { approvals?: Approval[] };
      if (res.ok && data.approvals) addApprovals(data.approvals);
    } catch {
      // New requests still arrive as events.
    }
  }, [addApprovals]);

  /** Parse agent-related events and derive status updates */
  const processGatewayEvent = useCallback((evt: GatewaySSEEvent) => {
    setLastEvent(evt);
    if (evt.event === "cron") setTaskEvents((count) => count + 1);

    const payload = evt.payload as Record<string, unknown> | null;
    if (!payload) return;

    const approval = parseApprovalEvent(evt.event, payload);
    if (approval) {
      if (approval.kind === "resolved") {
        dropApproval(approval.approvalId);
      } else {
        const { approval: request } = approval;
        addApprovals([request]);
        setAgentUpdates((prev) =>
          new Map(prev).set(request.agentId, {
            agentId: request.agentId,
            log: `[${new Date().toLocaleTimeString()}] approval requested: ${request.action.slice(0, 80)}`,
          }),
        );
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
  }, [updateTalks, addApprovals, dropApproval]);

  /** Connect to the SSE endpoint */
  const connect = useCallback(() => {
    if (eventSourceRef.current) return;

    const es = new EventSource("/api/events");
    eventSourceRef.current = es;

    es.addEventListener("status", (e) => {
      try {
        const data = JSON.parse(e.data) as ConnectionStatus;
        setGatewayConnected(data.connected);
        if (data.connected) void loadApprovals();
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
      setApprovals([]);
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
  }, [processGatewayEvent, updateTalks, loadApprovals]);

  useEffect(() => {
    // Keep the ref in sync with the latest connect callback
    connectRef.current = connect;
  }, [connect]);

  useEffect(() => {
    connect();

    // A phone puts hidden pages to sleep and drops the stream. Do not wait for
    // the timer when somebody looks at the page again.
    const wake = () => {
      if (document.visibilityState !== "visible" || eventSourceRef.current) return;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
      connectRef.current();
    };
    document.addEventListener("visibilitychange", wake);

    return () => {
      document.removeEventListener("visibilitychange", wake);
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
    approvals,
    dropApproval,
    taskEvents,
  };
}
