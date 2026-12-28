// ──────────────────────────────────────────────
// The conversation with an agent: saved history plus the reply that is just
// coming in. Both sides carry the run id, which is how they are matched.
// ──────────────────────────────────────────────

import { agentIdFromSessionKey } from "@/src/lib/approvalEvents";
import { mainSessionKey } from "@/src/lib/agentPrompt";
import type { AgentStatus } from "@/src/types/agent";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  runId?: string;
  /** Set when a colleague asked, not the operator. */
  from?: string;
}

/** The latest reply of an agent, as far as live events have told. */
export interface LiveReply {
  runId: string;
  state: "working" | "done" | "error";
  text: string;
  error?: string;
}

type Dict = Record<string, unknown>;

const asDict = (v: unknown): Dict | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Dict) : undefined;

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** Visible text only: no thinking, no tool calls. */
function textOf(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (asDict(part)?.type === "text" ? (str(asDict(part)?.text) ?? "") : ""))
    .filter(Boolean)
    .join("\n\n")
    .trim();
}

/** chat.history result → what a person would call the conversation. */
export function toChatMessages(result: unknown): ChatMessage[] {
  const raw = asDict(result)?.messages;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry, index): ChatMessage[] => {
    const message = asDict(entry);
    // A question from another agent is stored with the role "assistant", only its
    // provenance tells that this agent did not write it.
    const origin = asDict(message?.provenance);
    const from =
      origin?.kind === "inter_session" ? agentIdFromSessionKey(origin.sourceSessionKey) : undefined;
    const role = from ? "user" : message?.role;
    if (!message || (role !== "user" && role !== "assistant")) return [];
    const text = textOf(message.content);
    if (!text) return [];
    const meta = asDict(message.__openclaw);
    // Replies name their run, prompts carry it as "<runId>:user".
    const runId =
      role === "assistant"
        ? str(meta?.runId)
        : str(message.idempotencyKey)?.replace(/:user$/, "");
    const id = str(meta?.id) ?? `${role}-${index}`;
    return [from ? { id, role, text, runId, from } : { id, role, text, runId }];
  });
}

/** Status a chat event implies, or null when it says nothing new. */
export function chatEventStatus(payload: unknown): AgentStatus | null {
  switch (asDict(payload)?.state) {
    case "status":
      return "working";
    case "final":
    case "aborted":
    case "error":
      return "idle";
    default:
      return null;
  }
}

/** Fold a Gateway "chat" event into the live reply of the agent's main session. */
export function applyChatEvent(
  previous: LiveReply | undefined,
  payload: unknown,
): { agentId: string; reply: LiveReply } | null {
  const p = asDict(payload);
  const agentId = agentIdFromSessionKey(p?.sessionKey);
  const runId = str(p?.runId);
  // Cron jobs and other sessions of the agent are not part of this conversation.
  if (!p || !agentId || !runId || p.sessionKey !== mainSessionKey(agentId)) return null;

  const before = previous?.runId === runId ? previous.text : "";
  // The Gateway blanks the text for a moment before the final event. Keep it.
  const text = textOf(asDict(p.message)?.content) || before;

  switch (p.state) {
    case "status":
    case "delta":
      return { agentId, reply: { runId, state: "working", text } };
    case "final":
    case "aborted":
      return { agentId, reply: { runId, state: "done", text } };
    case "error":
      return {
        agentId,
        reply: { runId, state: "error", text, error: str(p.errorMessage) ?? "The run failed." },
      };
    default:
      return null;
  }
}

/**
 * History, prompts that are not in it yet, and the incoming reply as one list.
 * `loadedRun` is the finished run the history was last loaded for: from then on
 * the saved reply counts and the live one is dropped.
 */
export function mergeChat(
  history: ChatMessage[],
  pending: ChatMessage[],
  live: LiveReply | undefined,
  loadedRun: string | null,
): ChatMessage[] {
  const has = (role: ChatMessage["role"], runId?: string) =>
    history.some((m) => m.role === role && m.runId === runId);
  const merged = [...history, ...pending.filter((m) => !has("user", m.runId))];
  if (!live?.text) return merged;

  const saved =
    history.some(
      (m) => m.role === "assistant" && m.runId === live.runId && m.text === live.text,
    ) ||
    (loadedRun === live.runId && has("assistant", live.runId));
  if (!saved) {
    merged.push({ id: `live-${live.runId}`, role: "assistant", text: live.text, runId: live.runId });
  }
  return merged;
}

/** Group into exchanges: a prompt together with everything said in reply. */
export function toExchanges(messages: ChatMessage[]): ChatMessage[][] {
  const exchanges: ChatMessage[][] = [];
  for (const message of messages) {
    if (message.role === "user" || exchanges.length === 0) exchanges.push([]);
    exchanges[exchanges.length - 1].push(message);
  }
  return exchanges;
}
