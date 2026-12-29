import { toCron, toRhythm, type Rhythm } from "@/src/lib/schedule";
import type {
  OpenClawCronAddParams,
  OpenClawCronSchedule,
  OpenClawDelivery,
  OpenClawDeliveryChannel,
} from "@/src/types/cron";

// ──────────────────────────────────────────────
// Scheduled tasks as the Gateway stores them, and the form that edits them.
//
// The Gateway knows more kinds of tasks than ZimZ can edit, commands for
// example. So an edit only ever sends what the user has changed, and what the
// form cannot show, it leaves alone.
// ──────────────────────────────────────────────

/** Unlike the parameters for a new task, stored ones may use kinds ZimZ has never heard of. */
export interface Task {
  id: string;
  name: string;
  enabled: boolean;
  schedule: OpenClawCronSchedule;
  payload: { kind: string; text?: string; message?: string };
  agentId: string | null;
  sessionTarget: string;
  wakeMode: string;
  delivery: { mode?: string; channel?: string; to?: string };
  nextRun: number | null;
  lastRun: number | null;
  lastStatus: string | null;
  lastError: string | null;
}

type Raw = Record<string, unknown>;
const object = (value: unknown): Raw => (value && typeof value === "object" ? (value as Raw) : {});
const text = (value: unknown) => (typeof value === "string" ? value : null);
const number = (value: unknown) => (typeof value === "number" ? value : null);

export function toTask(value: unknown): Task | null {
  const raw = object(value);
  const id = text(raw.jobId) ?? text(raw.id);
  const schedule = object(raw.schedule);
  const payload = object(raw.payload);
  if (!id || !text(schedule.kind) || !text(payload.kind)) return null;
  const state = object(raw.state);
  return {
    id,
    name: text(raw.name) ?? id,
    enabled: raw.enabled !== false,
    schedule: schedule as unknown as OpenClawCronSchedule,
    payload: payload as Task["payload"],
    agentId: text(raw.agentId),
    sessionTarget: text(raw.sessionTarget) ?? "isolated",
    wakeMode: text(raw.wakeMode) ?? "now",
    delivery: object(raw.delivery) as Task["delivery"],
    nextRun: number(state.nextRunAtMs),
    lastRun: number(state.lastRunAtMs),
    lastStatus: text(state.lastStatus),
    lastError: text(state.lastError),
  };
}

/** What the agent is told, or null for tasks that do not talk to one. */
export function taskMessage({ payload }: Task): string | null {
  if (payload.kind === "systemEvent") return payload.text ?? "";
  if (payload.kind === "agentTurn") return payload.message ?? "";
  return null;
}

export interface TaskForm {
  name: string;
  agentId: string;
  message: string;
  /** null: a kind of schedule the form cannot show. It stays as it is. */
  rhythm: Rhythm | null;
  timezone: string;
  announce: boolean;
  channel: string;
  to: string;
}

export function newForm(agentId: string, timezone: string): TaskForm {
  return {
    name: "", agentId, message: "", rhythm: { mode: "daily", time: "09:00" }, timezone,
    announce: false, channel: "last", to: "",
  };
}

function rhythmOf(schedule: OpenClawCronSchedule): Rhythm | null {
  if (schedule.kind === "cron") return toRhythm(schedule.expr);
  if (schedule.kind === "at") return null;
  const minutes = schedule.everyMs / 60_000;
  if (!Number.isInteger(minutes)) return null;
  return minutes % 60 === 0
    ? { mode: "interval", every: minutes / 60, unit: "h" }
    : { mode: "interval", every: minutes, unit: "min" };
}

export function formOf(task: Task): TaskForm {
  return {
    name: task.name,
    agentId: task.agentId ?? "",
    message: taskMessage(task) ?? "",
    rhythm: rhythmOf(task.schedule),
    timezone: task.schedule.kind === "cron" ? (task.schedule.tz ?? "") : "",
    announce: task.delivery.mode === "announce",
    channel: task.delivery.channel ?? "last",
    to: task.delivery.to ?? "",
  };
}

export function formProblem(form: TaskForm, needsMessage: boolean): string | null {
  if (!form.name.trim()) return "Give the task a name.";
  const { rhythm } = form;
  if (rhythm?.mode === "interval" && !(Number.isInteger(rhythm.every) && rhythm.every >= 1)) return "Choose how often it runs.";
  if (rhythm?.mode === "interval" && rhythm.every > (rhythm.unit === "min" ? 59 : 23)) {
    return rhythm.unit === "min" ? "Use hours from 60 minutes on." : "Use days from 24 hours on.";
  }
  if (rhythm?.mode === "weekly" && rhythm.days.length === 0) return "Choose at least one day.";
  if (rhythm?.mode === "monthly" && !(rhythm.day >= 1 && rhythm.day <= 31)) return "Choose a day from 1 to 31.";
  if (rhythm?.mode === "custom" && rhythm.expr.trim().split(/\s+/).length !== 5) return "A cron expression has five fields.";
  if (needsMessage && !form.message.trim()) return "Tell the agent what to do.";
  return null;
}

const cronSchedule = (form: TaskForm): OpenClawCronSchedule => ({
  kind: "cron",
  expr: toCron(form.rhythm!),
  ...(form.timezone.trim() ? { tz: form.timezone.trim() } : {}),
});

const deliveryOf = (form: TaskForm): OpenClawDelivery =>
  form.announce
    ? {
        mode: "announce",
        channel: form.channel as OpenClawDeliveryChannel,
        ...(form.to.trim() ? { to: form.to.trim() } : {}),
      }
    : { mode: "none" };

export function newTask(form: TaskForm): OpenClawCronAddParams {
  return {
    name: form.name.trim(),
    schedule: cronSchedule(form),
    sessionTarget: "isolated",
    wakeMode: "now",
    payload: { kind: "agentTurn", message: form.message.trim() },
    ...(form.agentId ? { agentId: form.agentId } : {}),
    enabled: true,
    delivery: deliveryOf(form),
  };
}

/** Only what differs from the stored task. Empty when nothing was changed. */
export function taskPatch(task: Task, form: TaskForm): Record<string, unknown> {
  const before = formOf(task);
  const patch: Record<string, unknown> = {};
  const changed = (...keys: (keyof TaskForm)[]) =>
    keys.some((key) => JSON.stringify(before[key]) !== JSON.stringify(form[key]));

  if (changed("name")) patch.name = form.name.trim();
  if (changed("agentId")) patch.agentId = form.agentId || null;
  if (form.rhythm && changed("rhythm", "timezone")) {
    const { rhythm } = form;
    // An interval stays one: cron would tie it to the full hour.
    patch.schedule =
      task.schedule.kind === "every" && rhythm.mode === "interval"
        ? { ...task.schedule, everyMs: rhythm.every * (rhythm.unit === "h" ? 3_600_000 : 60_000) }
        : { ...(task.schedule.kind === "cron" ? task.schedule : {}), ...cronSchedule(form) };
  }
  if (taskMessage(task) !== null && changed("message")) {
    const key = task.payload.kind === "systemEvent" ? "text" : "message";
    patch.payload = { ...task.payload, [key]: form.message.trim() };
  }
  if (changed("announce", "channel", "to")) {
    patch.delivery = form.announce ? { ...task.delivery, ...deliveryOf(form) } : { mode: "none" };
  }
  return patch;
}
