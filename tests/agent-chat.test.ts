import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyChatEvent,
  chatEventStatus,
  mergeChat,
  toChatMessages,
  toExchanges,
  type ChatMessage,
  type LiveReply,
} from "@/src/lib/agentChat";

const gatewayRpc = vi.fn();
vi.mock("@/src/lib/openclawGateway", () => ({
  gatewayRpc: (method: string, params?: unknown) => gatewayRpc(method, params),
}));
import { GET } from "@/app/api/agents/[id]/messages/route";

// Shapes as recorded from a real Gateway (protocol 4).
const history = {
  messages: [
    { role: "user", content: "Welches Linux?", idempotencyKey: "r1:user", __openclaw: { id: "u1" } },
    {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "secret thoughts" },
        { type: "text", text: "Ich schaue nach." },
        { type: "toolCall", name: "web_search" },
      ],
      __openclaw: { id: "a1", runId: "r1" },
    },
    { role: "toolResult", content: [{ type: "text", text: "raw tool data" }], __openclaw: { id: "t1" } },
    { role: "assistant", content: [{ type: "toolCall", name: "x" }], __openclaw: { id: "a2", runId: "r1" } },
    { role: "assistant", content: [{ type: "text", text: "Debian." }], __openclaw: { id: "a3", runId: "r1" } },
  ],
};

const chat = (state: string, text?: string, extra: object = {}) => ({
  runId: "r2",
  sessionKey: "agent:dora:main",
  agentId: "dora",
  state,
  ...(text === undefined ? {} : { message: { role: "assistant", content: [{ type: "text", text }] } }),
  ...extra,
});

describe("toChatMessages", () => {
  it("keeps prompts and visible replies, nothing internal", () => {
    expect(toChatMessages(history)).toEqual([
      { id: "u1", role: "user", text: "Welches Linux?", runId: "r1" },
      { id: "a1", role: "assistant", text: "Ich schaue nach.", runId: "r1" },
      { id: "a3", role: "assistant", text: "Debian.", runId: "r1" },
    ]);
  });

  it.each([null, {}, { messages: "x" }, { messages: [null, 3, {}] }])("survives %j", (value) => {
    expect(toChatMessages(value)).toEqual([]);
  });
});

describe("chat events", () => {
  it("follows a reply from start to end and ignores the blank before the final", () => {
    let live: LiveReply | undefined;
    for (const event of [chat("status"), chat("delta", "Kaffee"), chat("delta", "Kaffee macht wach."), chat("delta", "")]) {
      live = applyChatEvent(live, event)?.reply;
    }
    expect(live).toEqual({ runId: "r2", state: "working", text: "Kaffee macht wach." });
    live = applyChatEvent(live, chat("final", "Kaffee macht wach."))?.reply;
    expect(live).toEqual({ runId: "r2", state: "done", text: "Kaffee macht wach." });
  });

  it("does not carry text over into the next run", () => {
    const previous: LiveReply = { runId: "r1", state: "done", text: "old" };
    expect(applyChatEvent(previous, chat("status"))?.reply.text).toBe("");
  });

  it("ignores other sessions of the same agent", () => {
    expect(applyChatEvent(undefined, chat("delta", "x", { sessionKey: "agent:dora:cron:1" }))).toBeNull();
  });

  it("reports why a run failed", () => {
    expect(applyChatEvent(undefined, chat("error", undefined, { errorMessage: "rate limit" }))?.reply).toMatchObject({
      state: "error",
      error: "rate limit",
    });
  });

  it("puts the robot to rest on the final event instead of waking it", () => {
    expect(chatEventStatus(chat("status"))).toBe("working");
    expect(chatEventStatus(chat("delta", "x"))).toBeNull();
    for (const end of ["final", "aborted", "error"]) expect(chatEventStatus(chat(end))).toBe("idle");
  });
});

describe("mergeChat", () => {
  const saved = toChatMessages(history);
  const sent: ChatMessage = { id: "sent-r2", role: "user", text: "Hi", runId: "r2" };
  const done: LiveReply = { runId: "r2", state: "done", text: "Hallo!" };
  const texts = (messages: ChatMessage[]) => messages.map((m) => m.text);

  it("shows a prompt and its reply before the history has them", () => {
    expect(texts(mergeChat(saved, [sent], done, null)).slice(-2)).toEqual(["Hi", "Hallo!"]);
  });

  it("shows nothing twice once the history has them", () => {
    const later: ChatMessage[] = [
      ...saved,
      { id: "u2", role: "user", text: "Hi", runId: "r2" },
      { id: "a9", role: "assistant", text: "Hallo!", runId: "r2" },
    ];
    expect(texts(mergeChat(later, [sent], done, null)).slice(-2)).toEqual(["Hi", "Hallo!"]);
    // The saved text may be cleaned up, it still replaces the live one.
    const cleaned = later.map((m) => (m.id === "a9" ? { ...m, text: "Hallo" } : m));
    expect(texts(mergeChat(cleaned, [sent], done, "r2")).slice(-2)).toEqual(["Hi", "Hallo"]);
  });

  it("keeps the same answer to a second prompt", () => {
    const again: LiveReply = { runId: "r3", state: "done", text: "Debian." };
    expect(texts(mergeChat(saved, [], again, null)).filter((t) => t === "Debian.")).toHaveLength(2);
  });
});

describe("toExchanges", () => {
  it("keeps a prompt together with all of its replies", () => {
    const next: ChatMessage = { id: "u2", role: "user", text: "Danke" };
    expect(toExchanges([...toChatMessages(history), next]).map((e) => e.length)).toEqual([3, 1]);
    expect(toExchanges([])).toEqual([]);
  });
});

describe("GET /api/agents/[id]/messages", () => {
  beforeEach(() => {
    gatewayRpc.mockReset();
  });
  const get = (id: string) => GET(new Request("http://localhost/x"), { params: Promise.resolve({ id }) });

  it("returns the main session without internal data", async () => {
    gatewayRpc.mockResolvedValue(history);
    const body = await (await get("dora")).text();
    expect(gatewayRpc).toHaveBeenCalledWith("chat.history", { sessionKey: "agent:dora:main", limit: 60 });
    expect(body).toContain("Debian.");
    expect(body).not.toMatch(/secret thoughts|raw tool data/);
  });

  it("rejects a crafted id and reports a Gateway failure", async () => {
    expect((await get("dora:cron")).status).toBe(400);
    expect(gatewayRpc).not.toHaveBeenCalled();
    gatewayRpc.mockRejectedValue(new Error("offline"));
    const res = await get("dora");
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "offline" });
  });
});
