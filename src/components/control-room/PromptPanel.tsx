"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Loader2, Send, X } from "lucide-react";
import { MAX_PROMPT_CHARS } from "@/src/lib/agentPrompt";
import type { Agent, AgentStatus } from "@/src/types/agent";

const statusStyle: Record<AgentStatus, { label: string; dot: string; text: string }> = {
  working: { label: "Working", dot: "bg-emerald-400", text: "text-emerald-300" },
  collaborating: { label: "Collaborating", dot: "bg-violet-400", text: "text-violet-300" },
  waiting: { label: "Waiting", dot: "bg-amber-300", text: "text-amber-200" },
  idle: { label: "Idle", dot: "bg-slate-400", text: "text-slate-300" },
};

type SendState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; runId?: string }
  | { kind: "error"; message: string };

interface PromptPanelProps {
  agent: Agent;
  onClose: () => void;
}

export default function PromptPanel({ agent, onClose }: PromptPanelProps) {
  const [message, setMessage] = useState("");
  const [state, setState] = useState<SendState>({ kind: "idle" });
  const style = statusStyle[agent.status];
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
      setMessage("");
      setState({ kind: "sent", runId: data.runId });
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
    <aside className="flex h-full flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold text-slate-100">{agent.name}</h3>
          <p className={`mt-1 inline-flex items-center gap-2 text-xs font-medium ${style.text}`}>
            <span className={`h-2 w-2 rounded-full ${style.dot}`} />
            {style.label}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close prompt panel"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <section>
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
          Current task
        </p>
        <p className="text-sm text-slate-200">{agent.currentTask || "—"}</p>
      </section>

      <section className="min-h-0 flex-1">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
          Agent log
        </p>
        <ul className="max-h-40 space-y-1 overflow-y-auto font-mono text-xs text-slate-300">
          {agent.logs.length === 0 ? (
            <li className="text-slate-500">No events yet</li>
          ) : (
            agent.logs.slice(-8).map((line, i) => <li key={`${i}-${line}`}>{line}</li>)
          )}
        </ul>
      </section>

      <form onSubmit={onSubmit} className="flex flex-col gap-2">
        <label htmlFor="prompt-input" className="sr-only">
          Prompt for {agent.name}
        </label>
        <textarea
          id="prompt-input"
          value={message}
          onChange={(e) => {
            setMessage(e.target.value);
            if (state.kind !== "sending") setState({ kind: "idle" });
          }}
          onKeyDown={onKeyDown}
          rows={3}
          placeholder={`Message ${agent.name}…`}
          className="w-full resize-y rounded-lg border border-slate-700 bg-slate-950/80 p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
        />
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs" aria-live="polite">
            {state.kind === "sent" && (
              <span className="text-emerald-300">
                Sent{state.runId ? ` · run ${state.runId.slice(0, 8)}` : ""}. The reply streams into the log.
              </span>
            )}
            {state.kind === "error" && <span className="text-rose-300">{state.message}</span>}
            {state.kind === "idle" && tooLong && (
              <span className="text-rose-300">Too long ({trimmed.length} / {MAX_PROMPT_CHARS})</span>
            )}
            {state.kind === "idle" && !tooLong && (
              <span className="hidden text-slate-500 sm:inline">Ctrl+Enter to send</span>
            )}
          </p>
          <button
            type="submit"
            disabled={!trimmed || tooLong || state.kind === "sending"}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-cyan-400/40 bg-cyan-500/15 px-4 py-2 text-sm font-medium text-cyan-100 transition-colors hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {state.kind === "sending" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Send
          </button>
        </div>
      </form>
    </aside>
  );
}
