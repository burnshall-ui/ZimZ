import { describe, expect, it } from "vitest";
import { toChatMessages } from "@/src/lib/agentChat";
import {
  applyTeamEvent,
  confirmAnswer,
  partnersOf,
  possibleAnswer,
  withTeamwork,
  type Talk,
} from "@/src/lib/teamwork";
import type { Agent } from "@/src/types/agent";

// Order and shape as recorded from a real Gateway: Dora asks Fritz.
const tool = (phase: string, toolCallId: string, name = "sessions_send") => ({
  runId: "dora-run",
  agentId: "dora",
  sessionKey: "agent:dora:main",
  stream: "item",
  data: { name, phase, toolCallId, kind: "tool" },
});
const life = (agent: string, runId: string, phase: string, sessionKey = `agent:${agent}:main`) => ({
  runId,
  agentId: agent,
  sessionKey,
  stream: "lifecycle",
  data: { phase },
});
const play = (events: unknown[], talks: Talk[] = []) => events.reduce<Talk[]>(applyTeamEvent, talks);
const asked = [tool("start", "outer"), tool("start", "inner")];
const answer = { agent: "fritz", run: "fritz-run" };

describe("agents asking each other", () => {
  it("knows who asks at once, and the pair only after it is confirmed", () => {
    const open = play([life("dora", "dora-run", "start"), ...asked]);
    expect(partnersOf(open)).toEqual(new Map([["dora", null]]));
    expect(possibleAnswer(open, life("fritz", "fritz-run", "start"))).toEqual(answer);

    const pair = partnersOf(confirmAnswer(open, "dora", answer));
    expect(pair.get("dora")).toEqual({ id: "fritz", role: "asks" });
    expect(pair.get("fritz")).toEqual({ id: "dora", role: "answers" });
  });

  it("ends with the answer, although two nested calls report it", () => {
    const pair = confirmAnswer(play(asked), "dora", answer);
    const answered = play([life("fritz", "fritz-run", "end")], pair);
    expect(partnersOf(answered).has("fritz")).toBe(false);
    expect(play([tool("end", "inner")], answered)).toHaveLength(1);
    expect(play([tool("end", "inner"), tool("end", "outer"), tool("end", "outer")], answered)).toEqual([]);
  });

  it("cleans up when the asking run stops without a tool result", () => {
    expect(play([...asked, life("dora", "dora-run", "error")])).toEqual([]);
  });

  it("does not pair runs that have nothing to do with it", () => {
    const open = play(asked);
    expect(possibleAnswer(open, life("dora", "other", "start"))).toBeNull();
    expect(possibleAnswer(open, life("fritz", "x", "start", "agent:fritz:cron:1"))).toBeNull();
    expect(possibleAnswer([], life("fritz", "fritz-run", "start"))).toBeNull();
    // The run in between was started by somebody else.
    expect(partnersOf(confirmAnswer(open, "main", answer))).toEqual(new Map([["dora", null]]));
  });

  it("ignores other tools and keeps the same array when nothing changes", () => {
    const talks: Talk[] = [];
    expect(applyTeamEvent(talks, tool("start", "c", "web_search"))).toBe(talks);
    expect(applyTeamEvent(talks, null)).toBe(talks);
    const open = play(asked);
    expect(applyTeamEvent(open, tool("start", "inner"))).toBe(open);
  });

  it("shows both as collaborating, but never hides that one waits for approval", () => {
    const agents = [
      { id: "dora", status: "working" },
      { id: "fritz", status: "waiting" },
      { id: "main", status: "idle" },
    ] as Agent[];
    const partners = partnersOf(confirmAnswer(play(asked), "dora", answer));
    expect(withTeamwork(agents, partners).map((a) => a.status)).toEqual(["collaborating", "waiting", "idle"]);
    expect(withTeamwork(agents, new Map())).toBe(agents);
  });
});

describe("question from a colleague in the history", () => {
  it("is not shown as something the agent said itself", () => {
    const [question] = toChatMessages({
      messages: [
        {
          role: "assistant",
          content: "Was kann ein Eckenradius besser?",
          idempotencyKey: "fritz-run:user",
          provenance: { kind: "inter_session", sourceSessionKey: "agent:dora:main", sourceTool: "sessions_send" },
          __openclaw: { id: "q1" },
        },
      ],
    });
    expect(question).toEqual({
      id: "q1",
      role: "user",
      from: "dora",
      runId: "fritz-run",
      text: "Was kann ein Eckenradius besser?",
    });
  });
});
