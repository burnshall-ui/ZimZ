"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { describeSchedule, toCron, type Rhythm } from "@/src/lib/schedule";
import { formProblem, type TaskForm } from "@/src/lib/tasks";
import type { Agent } from "@/src/types/agent";

const MODES: { mode: Rhythm["mode"]; label: string }[] = [
  { mode: "interval", label: "Interval" },
  { mode: "daily", label: "Daily" },
  { mode: "weekly", label: "Weekly" },
  { mode: "monthly", label: "Monthly" },
  { mode: "custom", label: "Cron" },
];
const DAYS = [[1, "Mo"], [2, "Tu"], [3, "We"], [4, "Th"], [5, "Fr"], [6, "Sa"], [0, "Su"]] as const;
const CHANNELS = ["last", "telegram", "whatsapp", "discord", "slack", "signal"];

interface TaskEditorProps {
  title: string;
  initial: TaskForm;
  agents: Agent[];
  /** Tasks that run a command have no message to edit. */
  hasMessage: boolean;
  submitLabel: string;
  onCancel: () => void;
  /** Rejects with a readable message. */
  onSubmit: (form: TaskForm) => Promise<void>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 text-sm text-slate-400">
      {label}
      <span className="mt-1.5 block">{children}</span>
    </label>
  );
}

/** Keeps the time when switching between the kinds that have one. */
function switchTo(mode: Rhythm["mode"], from: Rhythm): Rhythm {
  const time = "time" in from ? from.time : "09:00";
  if (mode === "interval") return { mode, every: 6, unit: "h" };
  if (mode === "daily") return { mode, time };
  if (mode === "weekly") return { mode, days: [1], time };
  if (mode === "monthly") return { mode, day: 1, time };
  return { mode, expr: "" };
}

export default function TaskEditor({ title, initial, agents, hasMessage, submitLabel, onCancel, onSubmit }: TaskEditorProps) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (patch: Partial<TaskForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setProblem(null);
  };
  const { rhythm } = form;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const missing = formProblem(form, hasMessage);
    if (missing) return setProblem(missing);
    setBusy(true);
    try {
      await onSubmit(form);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "Saving failed");
      setBusy(false);
    }
  }

  const time = rhythm && "time" in rhythm && (
    <input
      type="time" required aria-label="Time" value={rhythm.time}
      onChange={(event) => change({ rhythm: { ...rhythm, time: event.target.value } })}
      className="holo-input w-32"
    />
  );

  return (
    <form onSubmit={submit} className="holo space-y-5 p-5 sm:p-6">
      <h2 className="font-[family-name:var(--font-orbitron)] text-lg font-bold text-cyan-100">{title}</h2>
      <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
        <Field label="Name">
          <input value={form.name} onChange={(event) => change({ name: event.target.value })} placeholder="Morning briefing" className="holo-input w-full" />
        </Field>
        <Field label="Agent">
          <select value={form.agentId} onChange={(event) => change({ agentId: event.target.value })} className="holo-input w-full">
            {!agents.some(({ id }) => id === form.agentId) && <option value={form.agentId}>{form.agentId || "Default"}</option>}
            {agents.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </Field>
      </div>

      {hasMessage && (
        <Field label="What should the agent do?">
          <textarea
            rows={4} value={form.message} onChange={(event) => change({ message: event.target.value })}
            placeholder="Sum up what happened overnight and tell me what needs attention."
            className="holo-input w-full resize-y leading-relaxed"
          />
        </Field>
      )}

      {rhythm ? (
        <fieldset className="space-y-3">
          <legend className="mb-1.5 text-sm text-slate-400">When?</legend>
          <div className="grid grid-cols-5 gap-1.5 sm:flex">
            {MODES.map(({ mode, label }) => (
              <button
                key={mode} type="button" aria-pressed={rhythm.mode === mode}
                onClick={() => rhythm.mode !== mode && change({ rhythm: switchTo(mode, rhythm) })}
                className={`holo-chip ${rhythm.mode === mode ? "holo-chip-on" : ""}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
            {rhythm.mode === "interval" && (
              <>
                Every
                <input
                  type="number" min={1} aria-label="Interval" value={rhythm.every || ""}
                  onChange={(event) => change({ rhythm: { ...rhythm, every: event.target.valueAsNumber || 0 } })}
                  className="holo-input w-20"
                />
                <select
                  aria-label="Unit" value={rhythm.unit}
                  onChange={(event) => change({ rhythm: { ...rhythm, unit: event.target.value as "min" | "h" } })}
                  className="holo-input"
                >
                  <option value="min">minutes</option>
                  <option value="h">hours</option>
                </select>
              </>
            )}
            {rhythm.mode === "weekly" && (
              <div className="grid w-full grid-cols-7 gap-1.5 sm:flex sm:w-auto">
              {DAYS.map(([day, label]) => {
                const on = rhythm.days.includes(day);
                const days = on ? rhythm.days.filter((d) => d !== day) : [...rhythm.days, day].sort();
                return (
                  <button
                    key={day} type="button" aria-pressed={on} onClick={() => change({ rhythm: { ...rhythm, days } })}
                    className={`holo-chip ${on ? "holo-chip-on" : ""}`}
                  >
                    {label}
                  </button>
                );
              })}
              </div>
            )}
            {rhythm.mode === "monthly" && (
              <>
                On day
                <input
                  type="number" min={1} max={31} aria-label="Day of the month" value={rhythm.day || ""}
                  onChange={(event) => change({ rhythm: { ...rhythm, day: event.target.valueAsNumber || 0 } })}
                  className="holo-input w-20"
                />
              </>
            )}
            {rhythm.mode === "custom" && (
              <input
                aria-label="Cron expression" value={rhythm.expr} placeholder="0 9-17 * * 1-5" spellCheck={false} autoCapitalize="off"
                onChange={(event) => change({ rhythm: { mode: "custom", expr: event.target.value } })}
                className="holo-input w-full max-w-xs font-mono"
              />
            )}
            {time && <>at {time}</>}
          </div>
          {rhythm.mode !== "interval" && (
            <Field label="Time zone">
              <input value={form.timezone} onChange={(event) => change({ timezone: event.target.value })} placeholder="Europe/Berlin" spellCheck={false} className="holo-input w-full max-w-xs" />
            </Field>
          )}
        </fieldset>
      ) : (
        <p className="text-sm text-slate-400">This task runs once, its time stays as it is.</p>
      )}

      <div className="space-y-3">
        <label className="flex items-center gap-3 text-sm text-slate-300">
          <input type="checkbox" checked={form.announce} onChange={(event) => change({ announce: event.target.checked })} className="h-5 w-5 accent-cyan-400" />
          Send me the result
        </label>
        {form.announce && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Channel">
              <select value={form.channel} onChange={(event) => change({ channel: event.target.value })} className="holo-input w-full">
                {[...new Set([...CHANNELS, form.channel])].map((channel) => (
                  <option key={channel} value={channel}>{channel === "last" ? "last active" : channel}</option>
                ))}
              </select>
            </Field>
            <Field label="Recipient (optional)">
              <input value={form.to} onChange={(event) => change({ to: event.target.value })} spellCheck={false} className="holo-input w-full" />
            </Field>
          </div>
        )}
      </div>

      {problem && <p role="alert" className="text-sm text-rose-300">{problem}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={busy} className="holo-button holo-quiet">Cancel</button>
        <button type="submit" disabled={busy} className="holo-button">
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {submitLabel}
        </button>
      </div>
      {rhythm && rhythm.mode !== "custom" && !formProblem({ ...form, name: "x", message: "x" }, false) && (
        <p className="text-right text-xs text-slate-500">
          {describeSchedule(
            rhythm.mode === "interval"
              ? { kind: "every", everyMs: rhythm.every * (rhythm.unit === "h" ? 3_600_000 : 60_000) }
              : { kind: "cron", expr: toCron(rhythm) },
          )}
        </p>
      )}
    </form>
  );
}
