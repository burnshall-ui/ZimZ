"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { Loader2, Send, X } from "lucide-react";
import { MAX_PROMPT_CHARS } from "@/src/lib/agentPrompt";
import { agentStatus } from "@/src/lib/agentStatus";
import type { Agent } from "@/src/types/agent";

type SendState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent" }
  | { kind: "error"; message: string };

interface PromptPanelProps {
  agent: Agent;
  message: string;
  onMessageChange: (message: string) => void;
  onClose: () => void;
}

export default function PromptPanel({ agent, message, onMessageChange, onClose }: PromptPanelProps) {
  const [state, setState] = useState<SendState>({ kind: "idle" });
  const { label, color } = agentStatus[agent.status];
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
      setState({ kind: "sent" });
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
    <aside className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-t-2xl border border-slate-700/80 bg-[#0b1420] p-5 md:rounded-2xl compact:gap-3 compact:p-4 short:p-3">
      <header className="flex items-center gap-3">
        <h3 className="min-w-0 truncate text-lg font-semibold text-slate-100">{agent.name}</h3>
        <p className="inline-flex shrink-0 items-center gap-2 text-xs font-medium" style={{ color }}>
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
          {label}
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close prompt panel"
          className="-my-2 -mr-2 ml-auto shrink-0 rounded-lg p-3 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <section className="compact:order-2 short:hidden">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
          Current task
        </p>
        <p className="text-sm text-slate-200">{agent.currentTask || "—"}</p>
      </section>

      <section className="flex min-h-12 flex-1 flex-col compact:order-3">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">
          Agent log
        </p>
        {/* The newest line sits next to the text field: at the bottom on a large
            screen, at the top on a phone, where the field comes first. */}
        <ul className="terminal-scroll flex min-h-0 flex-1 flex-col-reverse justify-end gap-1 overflow-y-auto font-mono text-xs text-slate-300 compact:flex-col compact:justify-start">
          {agent.logs.length === 0 ? (
            <li className="text-slate-500">No events yet</li>
          ) : (
            agent.logs.slice(-30).reverse().map((line, i) => <li key={`${i}-${line}`}>{line}</li>)
          )}
        </ul>
      </section>

      {/* On a phone the text field comes right after the name, so it is there
          without scrolling and stays above the keyboard. */}
      <form onSubmit={onSubmit} className="compact:order-1">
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
          {state.kind === "sent" && (
            <span className="text-emerald-300">Sent. The reply shows up in the log.</span>
          )}
          {state.kind === "error" && <span className="text-rose-300">{state.message}</span>}
          {state.kind === "idle" && tooLong && (
            <span className="text-rose-300">Too long ({trimmed.length} / {MAX_PROMPT_CHARS})</span>
          )}
          {state.kind === "idle" && !tooLong && (
            <span className="text-slate-500 compact:hidden">Ctrl+Enter to send</span>
          )}
        </p>
      </form>
    </aside>
  );
}
