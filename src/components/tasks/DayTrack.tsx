"use client";

import { DAY, runsNextDay } from "@/src/lib/schedule";
import type { Task } from "@/src/lib/tasks";

const HOUR = DAY / 24;

interface DayTrackProps {
  tasks: Task[];
  now: number;
  /** Task whose runs stand out. */
  focus: string | null;
}

/** The next 24 hours as a line, with a light for every run. */
export default function DayTrack({ tasks, now, focus }: DayTrackProps) {
  const runs = tasks
    .filter((task) => task.enabled)
    .flatMap((task) => {
      const ahead = runsNextDay(task.schedule, task.nextRun, now);
      return ahead.map((at) => ({ at, id: task.id, often: ahead.length > 6 }));
    });
  const place = (at: number) => `${((at - now) / DAY) * 100}%`;
  const firstHour = new Date(now);
  firstHour.setMinutes(60, 0, 0);
  const hours = Array.from({ length: 24 }, (_, i) => firstHour.getTime() + i * HOUR).filter(
    (at) => new Date(at).getHours() % 3 === 0,
  );

  return (
    <div role="img" aria-label={`${runs.length} runs in the next 24 hours`} className="holo px-4 pb-2 pt-4">
      <div className="relative h-12">
        <div className="absolute inset-x-0 top-7 h-px bg-linear-to-r from-cyan-300/80 via-cyan-500/40 to-cyan-500/10" />
        <span className="absolute left-0 top-4 h-6 w-0.5 bg-amber-300 shadow-[0_0_10px_#fbbf24]" />
        {runs.map(({ at, id, often }) => {
          const lit = focus === null ? !often : focus === id;
          return (
            <span
              key={id + at}
              style={{ left: place(at) }}
              className={`absolute w-0.5 -translate-x-1/2 ${
                lit
                  ? "top-3.5 h-6.5 bg-cyan-200 shadow-[0_0_10px_#22d3ee]"
                  : often
                    ? "top-6 h-2 bg-cyan-500/45"
                    : "top-5 h-4 bg-cyan-500/45"
              }`}
            />
          );
        })}
      </div>
      <div className="relative h-4 text-[10px] tabular-nums text-slate-400">
        {hours.map((at) => (
          <span key={at} style={{ left: place(at) }} className="absolute -translate-x-1/2">
            {String(new Date(at).getHours()).padStart(2, "0")}
          </span>
        ))}
      </div>
    </div>
  );
}
