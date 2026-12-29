import { describe, expect, it } from "vitest";
import { formOf, formProblem, newForm, newTask, taskMessage, taskPatch, toTask } from "@/src/lib/tasks";

// Shapes as the Gateway really stores them
const interval = toTask({
  id: "a", name: "Proactive check", enabled: true, agentId: "main", sessionTarget: "session:agent:main:main", wakeMode: "now",
  schedule: { kind: "every", everyMs: 1_800_000, anchorMs: 166_307 },
  payload: { kind: "agentTurn", message: "Look around", model: "x/y", timeoutSeconds: 90 },
  delivery: { mode: "announce" }, state: { nextRunAtMs: 5, lastStatus: "ok" },
})!;
const command = toTask({
  id: "b", name: "Backup reminder", agentId: "main", sessionTarget: "isolated",
  schedule: { kind: "cron", expr: "0 10 1 * *", tz: "Europe/Berlin", staggerMs: 0 },
  payload: { kind: "command", command: ["/usr/local/bin/check"] },
  delivery: { mode: "announce", channel: "telegram", to: "1" },
})!;

describe("editing tasks", () => {
  it("sends nothing when nothing was changed", () => {
    for (const task of [interval, command]) expect(taskPatch(task, formOf(task))).toEqual({});
  });

  it("renames without touching schedule or payload", () => {
    for (const task of [interval, command]) {
      expect(taskPatch(task, { ...formOf(task), name: " New " })).toEqual({ name: "New" });
    }
  });

  it("keeps an interval an interval, with its anchor", () => {
    const form = { ...formOf(interval), rhythm: { mode: "interval" as const, every: 2, unit: "h" as const } };
    expect(taskPatch(interval, form)).toEqual({ schedule: { kind: "every", everyMs: 7_200_000, anchorMs: 166_307 } });
  });

  it("keeps the settings of a message it changes", () => {
    expect(taskPatch(interval, { ...formOf(interval), message: "Look again" })).toEqual({
      payload: { kind: "agentTurn", message: "Look again", model: "x/y", timeoutSeconds: 90 },
    });
  });

  it("never writes a message into a task that runs a command", () => {
    expect(taskMessage(command)).toBeNull();
    expect(taskPatch(command, { ...formOf(command), message: "oops" })).toEqual({});
    expect(formProblem(formOf(command), false)).toBeNull();
  });

  it("moves a cron task and keeps what the form does not show", () => {
    const form = { ...formOf(command), rhythm: { mode: "daily" as const, time: "07:05" } };
    expect(taskPatch(command, form)).toEqual({
      schedule: { kind: "cron", expr: "5 7 * * *", tz: "Europe/Berlin", staggerMs: 0 },
    });
  });
});

describe("new tasks", () => {
  const form = { ...newForm("main", "Europe/Berlin"), name: "Digest", message: "Sum it up" };

  it("become a prompt of their own", () => {
    expect(newTask(form)).toMatchObject({
      name: "Digest", agentId: "main", sessionTarget: "isolated",
      schedule: { kind: "cron", expr: "0 9 * * *", tz: "Europe/Berlin" },
      payload: { kind: "agentTurn", message: "Sum it up" }, delivery: { mode: "none" },
    });
  });

  it("say what is missing", () => {
    expect(formProblem(form, true)).toBeNull();
    expect(formProblem({ ...form, name: " " }, true)).toMatch(/name/);
    expect(formProblem({ ...form, message: "" }, true)).toMatch(/what to do/);
    expect(formProblem({ ...form, rhythm: { mode: "weekly", days: [], time: "09:00" } }, true)).toMatch(/day/);
    expect(formProblem({ ...form, rhythm: { mode: "interval", every: 90, unit: "min" } }, true)).toMatch(/hours/);
  });
});
