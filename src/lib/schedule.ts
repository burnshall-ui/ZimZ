import type { OpenClawCronSchedule } from "@/src/types/cron";

// ──────────────────────────────────────────────
// Schedules in plain words, and when they are due during the next day.
// ──────────────────────────────────────────────

const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "in 23 min" style, without the "in". */
export function formatSpan(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / MINUTE));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

export function formatMoment(ms: number, timeZone?: string): string {
  return new Date(ms).toLocaleString("en-GB", {
    weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone,
  });
}

/** What the editor offers. Everything it cannot express stays a cron expression. */
export type Rhythm =
  | { mode: "interval"; every: number; unit: "min" | "h" }
  | { mode: "daily"; time: string }
  | { mode: "weekly"; days: number[]; time: string }
  | { mode: "monthly"; day: number; time: string }
  | { mode: "custom"; expr: string };

const isNumber = (field: string) => /^\d+$/.test(field);
const toTime = (hour: string, minute: string) => `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;

function parseDays(field: string): number[] | null {
  const days = new Set<number>();
  for (const part of field.split(",")) {
    const range = part.match(/^(\d)(?:-(\d))?$/);
    if (!range) return null;
    const from = Number(range[1]);
    const to = range[2] === undefined ? from : Number(range[2]);
    if (to < from || to > 7) return null;
    for (let day = from; day <= to; day++) days.add(day % 7);
  }
  return [...days].sort();
}

export function toRhythm(expr: string): Rhythm {
  const fields = expr.trim().split(/\s+/);
  const custom: Rhythm = { mode: "custom", expr: expr.trim() };
  if (fields.length !== 5) return custom;
  const [minute, hour, date, month, weekday] = fields;
  if (month !== "*") return custom;
  const anyDate = date === "*";
  const anyDay = weekday === "*";

  if (anyDate && anyDay) {
    const minutes = minute.match(/^\*\/(\d+)$/);
    if (minutes && hour === "*") return { mode: "interval", every: Number(minutes[1]), unit: "min" };
    if (minute === "0" && hour === "*") return { mode: "interval", every: 1, unit: "h" };
    const hours = hour.match(/^\*\/(\d+)$/);
    if (minute === "0" && hours) return { mode: "interval", every: Number(hours[1]), unit: "h" };
  }
  if (!isNumber(minute) || !isNumber(hour)) return custom;
  const time = toTime(hour, minute);
  if (anyDate && anyDay) return { mode: "daily", time };
  if (anyDate) {
    const days = parseDays(weekday);
    return days ? { mode: "weekly", days, time } : custom;
  }
  return anyDay && isNumber(date) ? { mode: "monthly", day: Number(date), time } : custom;
}

export function toCron(rhythm: Rhythm): string {
  if (rhythm.mode === "custom") return rhythm.expr.trim();
  if (rhythm.mode === "interval") {
    if (rhythm.unit === "min") return `*/${rhythm.every} * * * *`;
    return rhythm.every === 1 ? "0 * * * *" : `0 */${rhythm.every} * * *`;
  }
  const [hour, minute] = rhythm.time.split(":").map(Number);
  if (rhythm.mode === "daily") return `${minute} ${hour} * * *`;
  if (rhythm.mode === "weekly") return `${minute} ${hour} * * ${[...rhythm.days].sort().join(",")}`;
  return `${minute} ${hour} ${rhythm.day} * *`;
}

function ordinal(n: number) {
  const tail = n % 100 > 10 && n % 100 < 14 ? 0 : n % 10;
  return n + (["th", "st", "nd", "rd"][tail] ?? "th");
}

export function describeSchedule(schedule: OpenClawCronSchedule): string {
  if (schedule.kind === "every") {
    const span = formatSpan(schedule.everyMs);
    return `Every ${{ "1 min": "minute", "1 h": "hour", "1 day": "day" }[span] ?? span}`;
  }
  if (schedule.kind === "at") {
    const at = Date.parse(schedule.at);
    return Number.isNaN(at) ? `Once, ${schedule.at}` : `Once, ${formatMoment(at)}`;
  }
  const rhythm = toRhythm(schedule.expr);
  switch (rhythm.mode) {
    case "interval":
      if (rhythm.every === 1) return rhythm.unit === "h" ? "Every hour" : "Every minute";
      return `Every ${rhythm.every} ${rhythm.unit}`;
    case "daily":
      return `Every day, ${rhythm.time}`;
    case "weekly": {
      const days = rhythm.days.join();
      if (days === "1,2,3,4,5") return `Weekdays, ${rhythm.time}`;
      if (rhythm.days.length === 1) return `Every ${WEEKDAYS[rhythm.days[0]]}, ${rhythm.time}`;
      return `${rhythm.days.map((day) => WEEKDAYS[day].slice(0, 3)).join(", ")}, ${rhythm.time}`;
    }
    case "monthly":
      return `Monthly on the ${ordinal(rhythm.day)}, ${rhythm.time}`;
    default:
      return rhythm.expr;
  }
}

/** Values a cron field allows, or null when it uses something unknown. */
function allowed(field: string, low: number, high: number): Set<number> | null {
  const values = new Set<number>();
  for (const part of field.split(",")) {
    const match = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
    if (!match) return null;
    const step = match[2] ? Number(match[2]) : 1;
    const [from, to] = match[1] === "*" ? [low, high] : match[1].split("-").map(Number);
    if (step < 1) return null;
    const end = to ?? (match[2] ? high : from);
    for (let value = from; value <= end; value += step) values.add(value);
  }
  return values;
}

interface WallClock {
  at: number;
  minute: number;
  hour: number;
  date: number;
  month: number;
  weekday: number;
}

/** Every minute of the next day as a clock in that time zone shows it. */
function wallClock(now: number, timeZone?: string): WallClock[] {
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone, hourCycle: "h23", weekday: "short", day: "numeric", month: "numeric", hour: "numeric", minute: "numeric",
  });
  const start = Math.ceil(now / MINUTE) * MINUTE;
  const clock: WallClock[] = [];
  // Zones differ by quarters of an hour, so within one the minutes just count up.
  for (let at = start; at < now + DAY; ) {
    const part = Object.fromEntries(format.formatToParts(at).map((p) => [p.type, p.value]));
    const minute = Number(part.minute);
    const weekday = WEEKDAYS.findIndex((day) => day.startsWith(part.weekday));
    for (let k = minute; k < 15 * Math.floor(minute / 15) + 15 && at < now + DAY; k++, at += MINUTE) {
      clock.push({ at, minute: k, hour: Number(part.hour), date: Number(part.day), month: Number(part.month), weekday });
    }
  }
  return clock;
}

/** Moments a schedule is due within the next 24 hours, soonest first. */
export function runsNextDay(schedule: OpenClawCronSchedule, nextRun: number | null | undefined, now: number): number[] {
  const soon = nextRun && nextRun >= now - MINUTE && nextRun < now + DAY ? [nextRun] : [];
  if (schedule.kind === "at") return soon;
  if (schedule.kind === "every") {
    if (!soon.length || schedule.everyMs < MINUTE) return soon;
    const runs: number[] = [];
    for (let at = soon[0]; at < now + DAY; at += schedule.everyMs) runs.push(at);
    return runs;
  }
  const fields = schedule.expr.trim().split(/\s+/);
  if (fields.length !== 5) return soon;
  const [minutes, hours, dates, months, days] = [
    allowed(fields[0], 0, 59), allowed(fields[1], 0, 23), allowed(fields[2], 1, 31), allowed(fields[3], 1, 12), allowed(fields[4], 0, 7),
  ];
  if (!minutes || !hours || !dates || !months || !days) return soon;
  if (days.has(7)) days.add(0);
  // Cron's oddity: with both a date and a weekday given, either one is enough.
  const either = fields[2] !== "*" && fields[4] !== "*";
  return wallClock(now, schedule.tz)
    .filter((c) => {
      if (!minutes.has(c.minute) || !hours.has(c.hour) || !months.has(c.month)) return false;
      return either ? dates.has(c.date) || days.has(c.weekday) : dates.has(c.date) && days.has(c.weekday);
    })
    .map((c) => c.at);
}
