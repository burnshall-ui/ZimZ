import { runsNextDay } from "@/src/lib/schedule";
import type { Task } from "@/src/lib/tasks";

/** One run ahead on the dial in the floor. */
export interface DialMark {
  /** Time of day as a share of 24 hours. */
  turn: number;
  /** The soonest of all. */
  next: boolean;
  /** One of many runs of a frequent task, drawn quietly. */
  often: boolean;
  /** The task's last run went wrong. */
  failed: boolean;
}

/** Local time of day as a share of 24 hours. */
export function timeOfDay(ms: number): number {
  const date = new Date(ms);
  return (date.getHours() * 60 + date.getMinutes()) / 1440;
}

const OFTEN = 6;

export function dialMarks(tasks: Task[], now: number): DialMark[] {
  const runs = tasks
    .filter((task) => task.enabled)
    .flatMap((task) => {
      const ahead = runsNextDay(task.schedule, task.nextRun, now);
      return ahead.map((at) => ({ at, often: ahead.length > OFTEN, failed: task.lastStatus === "error" }));
    })
    .sort((a, b) => a.at - b.at);
  // Drawn in this order, so the quiet ones end up below the others.
  return runs
    .map(({ at, often, failed }, i) => ({ turn: timeOfDay(at), next: i === 0, often, failed }))
    .sort((a, b) => Number(b.often) - Number(a.often) || Number(a.next) - Number(b.next));
}

/** The enabled task that is due first, with the time of its run. */
export function nextUp(tasks: Task[], now: number): { task: Task; at: number } | null {
  const due = tasks
    .filter((task) => task.enabled && task.nextRun !== null && task.nextRun > now - 60_000)
    .sort((a, b) => a.nextRun! - b.nextRun!);
  return due.length ? { task: due[0], at: due[0].nextRun! } : null;
}
