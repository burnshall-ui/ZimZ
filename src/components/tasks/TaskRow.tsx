"use client";

import { useState } from "react";
import { ChevronDown, Loader2, Pause, Pencil, Play, Trash2, Zap } from "lucide-react";
import { describeSchedule, formatMoment, formatSpan } from "@/src/lib/schedule";
import { taskMessage, type Task } from "@/src/lib/tasks";

interface TaskRowProps {
  task: Task;
  agentName: string;
  now: number;
  open: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRun: () => Promise<void>;
  onEnable: (enabled: boolean) => Promise<void>;
}

export default function TaskRow({ task, agentName, now, open, onToggle, onEdit, onDelete, onRun, onEnable }: TaskRowProps) {
  const [busy, setBusy] = useState<string | null>(null);
  // lastRun: the run before the one it talks about.
  const [note, setNote] = useState<{ text: string; bad: boolean; lastRun: number | null } | null>(null);
  const failed = task.lastStatus === "error";
  const message = taskMessage(task);
  const due = task.enabled && task.nextRun !== null ? formatSpan(task.nextRun - now) : null;

  async function attempt(what: string, work: () => Promise<void>, done?: string) {
    setBusy(what);
    setNote(null);
    try {
      await work();
      if (done) setNote({ text: done, bad: false, lastRun: task.lastRun });
    } catch (cause) {
      setNote({ text: cause instanceof Error ? cause.message : "That did not work", bad: true, lastRun: task.lastRun });
    } finally {
      setBusy(null);
    }
  }

  const over = note !== null && !note.bad && task.lastRun !== note.lastRun;
  const facts = [
    task.nextRun !== null && task.enabled && ["Next run", formatMoment(task.nextRun)],
    task.lastRun !== null && ["Last run", `${formatMoment(task.lastRun)}${task.lastStatus ? `, ${task.lastStatus}` : ""}`],
    task.delivery.mode === "announce" && ["Reports to", task.delivery.channel ?? "last active channel"],
    task.schedule.kind === "cron" && task.schedule.tz && ["Time zone", task.schedule.tz],
  ].filter((fact): fact is [string, string] => Array.isArray(fact));

  return (
    <li className={`holo ${task.enabled ? "" : "opacity-60"}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-4 p-4 text-left">
        <span
          aria-hidden="true"
          className={`h-10 w-1 shrink-0 ${
            failed ? "bg-rose-400 shadow-[0_0_12px_#fb7185]" : task.enabled ? "bg-cyan-300 shadow-[0_0_12px_#22d3ee]" : "bg-slate-600"
          }`}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-slate-50">{task.name}</span>
          <span className="mt-0.5 block truncate text-sm text-slate-400">
            {describeSchedule(task.schedule)} <span className="text-slate-600">/</span> {agentName}
          </span>
          {failed && <span className="mt-0.5 block text-sm text-rose-300">Last run failed</span>}
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-[family-name:var(--font-orbitron)] text-base font-bold tabular-nums text-cyan-100">
            {due ?? (task.enabled ? "–" : "Paused")}
          </span>
        </span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="border-t border-cyan-300/10 px-4 pb-4 pt-3 sm:pl-9">
          {message !== null ? (
            <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">{message}</p>
          ) : (
            <p className="text-sm text-slate-400">Runs a command on the server ({task.payload.kind}). ZimZ shows it, but cannot change what it does.</p>
          )}
          <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            {facts.map(([label, value]) => (
              <div key={label} className="flex gap-2">
                <dt className="text-slate-500">{label}</dt>
                <dd className="min-w-0 break-words text-slate-300">{value}</dd>
              </div>
            ))}
          </dl>
          {failed && task.lastError && <p className="mt-2 break-words text-sm text-rose-300">{task.lastError}</p>}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:flex">
            <button type="button" disabled={busy !== null} onClick={() => attempt("run", onRun, "Started.")} className="holo-button">
              {busy === "run" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
              Run now
            </button>
            <button type="button" disabled={busy !== null} onClick={() => attempt("enable", () => onEnable(!task.enabled))} className="holo-button">
              {busy === "enable" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : task.enabled ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              {task.enabled ? "Pause" : "Resume"}
            </button>
            <button type="button" disabled={busy !== null} onClick={onEdit} className="holo-button">
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </button>
            <button type="button" disabled={busy !== null} onClick={onDelete} className="holo-button holo-danger sm:ml-auto">
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
          {note && !(over && failed) && (
            <p role="status" className={`mt-3 text-sm ${note.bad ? "text-rose-300" : "text-cyan-200"}`}>{over ? "Finished." : note.text}</p>
          )}
        </div>
      )}
    </li>
  );
}
