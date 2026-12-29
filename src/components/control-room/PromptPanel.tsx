"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Loader2, Send, X } from "lucide-react";
import AgentSettings from "@/src/components/control-room/AgentSettings";
import ApprovalCard from "@/src/components/control-room/ApprovalCard";
import MindIcon from "@/src/components/control-room/MindIcon";
import Conversation from "@/src/components/control-room/Conversation";
import { useAgentChat } from "@/src/hooks/useAgentChat";
import type { Approval } from "@/src/lib/approvalEvents";
import type { LiveReply } from "@/src/lib/agentChat";
import { MAX_PROMPT_CHARS } from "@/src/lib/agentPrompt";
import { agentStatus } from "@/src/lib/agentStatus";
import type { Agent } from "@/src/types/agent";

type SendState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "error"; message: string };

interface PromptPanelProps {
  agent: Agent;
  status: string;
  /** Agent id to name, for questions that came from a colleague. */
  names: Record<string, string>;
  /** What this agent waits for, oldest first. */
  approvals: Approval[];
  onDecided: (approvalId: string) => void;
  /** Reply that is coming in right now, or the last one that did. */
  live: LiveReply | undefined;
  connected: boolean;
  message: string;
  onMessageChange: (message: string) => void;
  onSaved: Parameters<typeof AgentSettings>[0]["onSaved"];
  onDelete: Parameters<typeof AgentSettings>[0]["onDelete"];
  onClose: () => void;
}

export default function PromptPanel({
  agent,
  status,
  names,
  approvals,
  onDecided,
  live,
  connected,
  message,
  onMessageChange,
  onSaved,
  onDelete,
  onClose,
}: PromptPanelProps) {
  const chat = useAgentChat(agent.id, live, connected);
  const list = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<SendState>({ kind: "idle" });
  const [settings, setSettings] = useState(false);
  const { color } = agentStatus[agent.status];
  const trimmed = message.trim();
  const tooLong = trimmed.length > MAX_PROMPT_CHARS;

  async function send() {
    if (!trimmed || tooLong || state.kind === "sending") return;
    setState({ kind: "sending" });
    try {
      const res = await fetch(`/api/agents/${encodeURIComponent(agent.id)}/prompt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        throw new Error(data.error ?? `Request failed (${res.status})`);
      }
      onMessageChange("");
      setState({ kind: "idle" });
      if (typeof data.runId === "string") chat.addPrompt(trimmed, data.runId);
      // Position 0 is the newest message, on a phone as well as on a large screen.
      list.current?.scrollTo({ top: 0 });
    } catch (error) {
      setState({
        kind: "error",
        message: error instanceof Error ? error.message : "Failed to send prompt",
      });
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Ctrl/Cmd+Enter sends, plain Enter keeps adding lines.
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void send();
    }
  }

  return (
    <aside className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-t-2xl border border-slate-700/80 bg-[#0b1420] p-5 md:rounded-2xl compact:gap-3 compact:p-4 max-md:pb-[max(1rem,env(safe-area-inset-bottom))] short:p-3">
      <header className="flex items-center gap-3">
        <h3 className="min-w-0 truncate text-lg font-semibold text-slate-100">{agent.name}</h3>
        <p className="inline-flex shrink-0 items-center gap-2 text-xs font-medium" style={{ color }}>
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
          {status}
        </p>
        <button
          type="button"
          onClick={() => setSettings((open) => !open)}
          aria-label={`Settings of ${agent.name}`}
          aria-pressed={settings}
          // A thumb is wide: keep a full button's distance to the one that closes.
          className={`-my-2.5 ml-auto mr-6 shrink-0 rounded-lg p-2.5 hover:bg-slate-800 hover:text-slate-200 ${
            settings ? "text-cyan-300 drop-shadow-[0_0_6px_#22d3ee]" : "text-slate-300"
          }`}
        >
          <MindIcon className="h-6 w-6" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close prompt panel"
          className="-my-2.5 -mr-2 shrink-0 rounded-lg p-3.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      {approvals.length > 0 && (
        <ApprovalCard
          key={approvals[0].id}
          agentName={agent.name}
          approval={approvals[0]}
          more={approvals.length - 1}
          onDecided={onDecided}
        />
      )}

      {settings && <AgentSettings agent={agent} onSaved={onSaved} onDelete={onDelete} />}
      {!settings && <Conversation
        agentName={agent.name}
        names={names}
        messages={chat.messages}
        loading={chat.loading}
        thinking={chat.thinking}
        error={chat.error}
        listRef={list}
      />}

      {/* On a phone the text field comes right after the name, so it is there
          without scrolling and stays above the keyboard. */}
      {!settings && <form onSubmit={onSubmit} className="compact:order-1">
        <div className="flex items-end gap-2">
          <label htmlFor="prompt-input" className="sr-only">
            Prompt for {agent.name}
          </label>
          <textarea
            id="prompt-input"
            value={message}
            onChange={(e) => {
              onMessageChange(e.target.value);
              if (state.kind !== "sending") setState({ kind: "idle" });
            }}
            onKeyDown={onKeyDown}
            placeholder={`Message ${agent.name}…`}
            className="h-24 min-w-0 flex-1 resize-none rounded-lg border border-slate-700 bg-slate-950/80 p-3 text-base text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none md:text-sm compact:h-18 compact:text-base"
          />
          <button
            type="submit"
            aria-label="Send"
            disabled={!trimmed || tooLong || state.kind === "sending"}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-cyan-400/40 bg-cyan-500/15 text-cyan-100 transition-colors hover:bg-cyan-500/25 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {state.kind === "sending" ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Send className="h-5 w-5" />
            )}
          </button>
        </div>
        <p className="mt-2 text-xs empty:hidden" aria-live="polite">
          {live?.state === "error" && state.kind === "idle" && (
            <span className="block text-rose-300">{agent.name} could not answer: {live.error}</span>
          )}
          {state.kind === "error" && <span className="text-rose-300">{state.message}</span>}
          {state.kind === "idle" && tooLong && (
            <span className="text-rose-300">Too long ({trimmed.length} / {MAX_PROMPT_CHARS})</span>
          )}
          {state.kind === "idle" && !tooLong && (
            <span className="text-slate-500 compact:hidden">Ctrl+Enter to send</span>
          )}
        </p>
      </form>}
    </aside>
  );
}
