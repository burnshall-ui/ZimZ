import { describe, expect, it } from "vitest";
import { describeSchedule, formatSpan, runsNextDay, toCron, toRhythm } from "@/src/lib/schedule";

const cron = (expr: string, tz = "Europe/Berlin") => ({ kind: "cron" as const, expr, tz });
// Tuesday, 29 December 2026, 18:05 in Berlin
const NOW = Date.parse("2026-12-29T17:05:00Z");
const berlin = (runs: number[]) =>
  runs.map((at) => new Date(at).toLocaleString("en-GB", { timeZone: "Europe/Berlin", day: "2-digit", hour: "2-digit", minute: "2-digit" }));

describe("schedules in words", () => {
  it.each([
    ["*/30 * * * *", "Every 30 min"],
    ["0 * * * *", "Every hour"],
    ["0 */6 * * *", "Every 6 h"],
    ["30 8 * * *", "Every day, 08:30"],
    ["0 9 * * 1", "Every Monday, 09:00"],
    ["0 9 * * 7", "Every Sunday, 09:00"],
    ["15 7 * * 1-5", "Weekdays, 07:15"],
    ["0 18 * * 1,4", "Mon, Thu, 18:00"],
    ["0 10 1 * *", "Monthly on the 1st, 10:00"],
    ["0 10 12 * *", "Monthly on the 12th, 10:00"],
    ["0 10 1 6 *", "0 10 1 6 *"],
    ["0 9-17 * * *", "0 9-17 * * *"],
  ])("%s", (expr, words) => expect(describeSchedule(cron(expr))).toBe(words));

  it("knows plain intervals", () => {
    expect(describeSchedule({ kind: "every", everyMs: 1_800_000 })).toBe("Every 30 min");
    expect(describeSchedule({ kind: "every", everyMs: 3_600_000 })).toBe("Every hour");
  });

  it.each(["*/30 * * * *", "0 * * * *", "0 */6 * * *", "30 8 * * *", "0 18 * * 1,4", "0 10 1 * *", "0 10 1 6 *"])(
    "survives the editor unchanged: %s",
    (expr) => expect(toCron(toRhythm(expr))).toBe(expr),
  );

  it("counts down in readable steps", () => {
    expect([20_000, 23 * 60_000, 95 * 60_000, 26 * 3_600_000, 80 * 3_600_000].map(formatSpan)).toEqual([
      "now", "23 min", "1 h 35 min", "1 day", "3 days",
    ]);
  });
});

describe("runs during the next day", () => {
  it("follows the task's own time zone", () => {
    expect(berlin(runsNextDay(cron("30 8 * * *"), null, NOW))).toEqual(["30, 08:30"]);
    expect(berlin(runsNextDay(cron("30 8 * * *", "UTC"), null, NOW))).toEqual(["30, 09:30"]);
    expect(berlin(runsNextDay(cron("30 8 * * *", "Asia/Kolkata"), null, NOW))).toEqual(["30, 04:00"]);
  });

  it("respects weekdays and dates", () => {
    expect(runsNextDay(cron("0 9 * * 1"), null, NOW)).toEqual([]);
    expect(berlin(runsNextDay(cron("0 9 * * 3"), null, NOW))).toEqual(["30, 09:00"]);
    expect(runsNextDay(cron("0 10 1 * *"), null, NOW)).toEqual([]);
  });

  it("repeats within the day", () => {
    expect(runsNextDay(cron("0 */6 * * *"), null, NOW)).toHaveLength(4);
    expect(runsNextDay({ kind: "every", everyMs: 1_800_000 }, NOW + 60_000, NOW)).toHaveLength(48);
  });

  it("falls back to what the Gateway says for anything unusual", () => {
    expect(runsNextDay(cron("0 9 L * *"), NOW + 5_000_000, NOW)).toEqual([NOW + 5_000_000]);
  });
});
