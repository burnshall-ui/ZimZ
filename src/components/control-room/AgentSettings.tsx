"use client";

import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import ConfirmDialog from "@/src/components/ConfirmDialog";
import type { Agent } from "@/src/types/agent";

const FILES = [
  { key: "soulMd", name: "SOUL.md", about: "Who the agent is: persona, tone and limits" },
  { key: "memoryMd", name: "MEMORY.md", about: "What the agent remembers for good" },
] as const;

type FileKey = (typeof FILES)[number]["key"];

interface AgentSettingsProps {
  agent: Agent;
  /** The file is written, keep the new text. */
  onSaved: (agentId: string, updates: Partial<Record<FileKey, string>>) => void;
  /** Rejects with a readable message. */
  onDelete: (agentId: string) => Promise<void>;
}

export default function AgentSettings({ agent, onSaved, onDelete }: AgentSettingsProps) {
  const [open, setOpen] = useState<FileKey>("soulMd");
  // Only what was typed here, so a file that changes meanwhile is not overwritten.
  const [drafts, setDrafts] = useState<Partial<Record<FileKey, string>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const file = FILES.find(({ key }) => key === open)!;
  const changed = (key: FileKey) => drafts[key] !== undefined && drafts[key] !== agent[key];
  const dirty = FILES.some(({ key }) => changed(key));

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "That did not work");
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    attempt(async () => {
      const updates = Object.fromEntries(FILES.filter(({ key }) => changed(key)).map(({ key }) => [key, drafts[key]]));
      const res = await fetch(`/api/agents/${encodeURIComponent(agent.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error ?? `Saving failed (${res.status})`);
      onSaved(agent.id, updates);
      setDrafts({});
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div role="tablist" aria-label="Workspace files" className="flex gap-1">
        {FILES.map(({ key, name }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={key === open}
            onClick={() => setOpen(key)}
            className={`border-b-2 px-3 py-2 font-mono text-xs transition-colors ${
              key === open ? "border-cyan-300 text-cyan-100" : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            {name}
            {changed(key) && <span className="ml-1.5 text-amber-300" aria-label="not saved">•</span>}
          </button>
        ))}
      </div>
      <label className="flex min-h-36 flex-1 flex-col gap-1.5 text-xs text-slate-400">
        {file.about}
        <textarea
          value={drafts[open] ?? agent[open]}
          onChange={(event) => setDrafts((current) => ({ ...current, [open]: event.target.value }))}
          spellCheck={false}
          className="terminal-scroll min-h-0 w-full flex-1 resize-none border border-slate-700 bg-slate-950/80 p-3 font-mono text-base leading-relaxed text-slate-200 focus:border-cyan-400/60 focus:outline-none md:text-xs"
        />
      </label>
      {problem && <p role="alert" className="text-xs text-rose-300">{problem}</p>}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setAsking(true)}
          disabled={busy}
          className="inline-flex items-center gap-2 px-2 py-2.5 text-xs text-rose-300/90 hover:text-rose-200 disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete agent
        </button>
        <button type="button" onClick={save} disabled={!dirty || busy} className="holo-button">
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Save
        </button>
      </div>
      <ConfirmDialog
        open={asking}
        title={`Delete ${agent.name}?`}
        message={`This removes the agent "${agent.id}" with its workspace, conversations and memory. It cannot be undone.`}
        confirmLabel="Delete agent"
        cancelLabel="Keep"
        variant="danger"
        onConfirm={() => {
          setAsking(false);
          void attempt(() => onDelete(agent.id));
        }}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
