// ──────────────────────────────────────────────
// Agents asking each other
//
// An agent asks a colleague with the tool "sessions_send". Its tool event says
// that somebody is being asked, but not who. The colleague's new run says who
// answers, but not for whom. The message in the colleague's history names the
// sender, so a pair is only shown once that has confirmed it.
// ──────────────────────────────────────────────

import { mainSessionKey } from "@/src/lib/agentPrompt";
import type { Agent } from "@/src/types/agent";

const ASK_TOOL = "sessions_send";

/** One agent waiting for the answer of a colleague. */
export interface Talk {
  from: string;
  run: string;
  /** Open tool calls. One question can show up as two nested calls. */
  calls: string[];
  /** Who answers, once that is confirmed. */
  to?: { agent: string; run: string };
}

export interface Partner {
  id: string;
  role: "asks" | "answers";
}

interface AgentEvent {
  runId?: unknown;
  sessionKey?: unknown;
  agentId?: unknown;
  stream?: unknown;
  data?: { phase?: unknown; name?: unknown; toolCallId?: unknown };
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** Fold a Gateway "agent" event into the open talks. Same array when nothing changed. */
export function applyTeamEvent(talks: Talk[], payload: unknown): Talk[] {
  const event = (payload ?? {}) as AgentEvent;
  const run = str(event.runId);
  const agent = str(event.agentId);
  const phase = str(event.data?.phase);
  if (!run || !agent) return talks;

  if (event.stream === "lifecycle" && (phase === "end" || phase === "error")) {
    if (!talks.some((t) => t.run === run || t.to?.run === run)) return talks;
    return talks
      .filter((t) => t.run !== run)
      .map((t) => (t.to?.run === run ? { ...t, to: undefined } : t));
  }

  const call = str(event.data?.toolCallId);
  if (event.stream !== "item" || event.data?.name !== ASK_TOOL || !call) return talks;

  const open = talks.find((t) => t.run === run);
  if (phase === "start") {
    if (!open) return [...talks, { from: agent, run, calls: [call] }];
    if (open.calls.includes(call)) return talks;
    return talks.map((t) => (t === open ? { ...t, calls: [...t.calls, call] } : t));
  }
  if (phase === "end" && open?.calls.includes(call)) {
    const calls = open.calls.filter((c) => c !== call);
    return calls.length > 0
      ? talks.map((t) => (t === open ? { ...t, calls } : t))
      : talks.filter((t) => t !== open);
  }
  return talks;
}

/** Agent and run to look up, if this event may be a colleague starting to answer. */
export function possibleAnswer(talks: Talk[], payload: unknown): { agent: string; run: string } | null {
  const event = (payload ?? {}) as AgentEvent;
  const run = str(event.runId);
  const agent = str(event.agentId);
  if (event.stream !== "lifecycle" || event.data?.phase !== "start" || !run || !agent) return null;
  if (event.sessionKey !== mainSessionKey(agent)) return null;
  return talks.some((t) => t.from !== agent && !t.to) ? { agent, run } : null;
}

export function confirmAnswer(talks: Talk[], from: string, answer: { agent: string; run: string }): Talk[] {
  const open = talks.find((t) => t.from === from && !t.to);
  return open ? talks.map((t) => (t === open ? { ...t, to: answer } : t)) : talks;
}

/** Everyone in a talk. The value is null while it is not known yet who answers. */
export function partnersOf(talks: Talk[]): Map<string, Partner | null> {
  const partners = new Map<string, Partner | null>();
  for (const { from, to } of talks) {
    partners.set(from, to ? { id: to.agent, role: "asks" } : null);
    if (to && !partners.get(to.agent)) partners.set(to.agent, { id: from, role: "answers" });
  }
  return partners;
}

/** Show agents in a talk as collaborating. Waiting for the operator matters more. */
export function withTeamwork(agents: Agent[], partners: Map<string, Partner | null>): Agent[] {
  if (partners.size === 0) return agents;
  return agents.map((agent) =>
    partners.has(agent.id) && agent.status !== "waiting"
      ? { ...agent, status: "collaborating" as const }
      : agent,
  );
}
