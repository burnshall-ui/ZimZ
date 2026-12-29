import { beforeEach, describe, expect, it, vi } from "vitest";

const gatewayRpc = vi.fn();

vi.mock("@/src/lib/openclawGateway", () => ({
  gatewayRpc: (method: string, params?: unknown) => gatewayRpc(method, params),
  gatewayEvents: { connect: vi.fn(), isConnected: () => true },
}));

import { POST as sendPrompt } from "@/app/api/agents/[id]/prompt/route";
import { MAX_PROMPT_CHARS } from "@/src/lib/agentPrompt";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const jsonRequest = (body: unknown) =>
  new Request("http://localhost:3000/api/agents/x/prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

beforeEach(() => {
  gatewayRpc.mockReset();
});

describe("POST /api/agents/[id]/prompt", () => {
  it("sends the prompt into the agent's main session via chat.send", async () => {
    gatewayRpc.mockResolvedValue({ status: "started", runId: "run-1", runStarted: true });

    const res = await sendPrompt(jsonRequest({ message: "  Status bitte  " }), ctx("sigi"));

    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({
      ok: true,
      agentId: "sigi",
      runId: "run-1",
      status: "started",
    });

    expect(gatewayRpc).toHaveBeenCalledTimes(1);
    const [method, params] = gatewayRpc.mock.calls[0];
    expect(method).toBe("chat.send");
    // Exact shape: the Gateway schema is closed, extra fields are rejected.
    expect(Object.keys(params).sort()).toEqual(
      ["agentId", "idempotencyKey", "message", "sessionKey"],
    );
    expect(params).toMatchObject({
      sessionKey: "agent:sigi:main",
      agentId: "sigi",
      message: "Status bitte",
    });
    expect(params.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("uses a fresh idempotency key for every click", async () => {
    gatewayRpc.mockResolvedValue({});

    await sendPrompt(jsonRequest({ message: "ping" }), ctx("sigi"));
    await sendPrompt(jsonRequest({ message: "ping" }), ctx("sigi"));

    const keys = gatewayRpc.mock.calls.map(([, p]) => p.idempotencyKey);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it.each([
    ["an id with a colon", "sigi:evil"],
    ["an id with a slash", "../main"],
    ["an empty id", ""],
  ])("rejects %s before touching the Gateway", async (_label, id) => {
    const res = await sendPrompt(jsonRequest({ message: "hi" }), ctx(id));

    expect(res.status).toBe(400);
    expect(gatewayRpc).not.toHaveBeenCalled();
  });

  it.each([
    ["no message", {}],
    ["a blank message", { message: "   " }],
    ["a non-string message", { message: 42 }],
    ["a body that is not JSON", "not json"],
  ])("rejects %s", async (_label, body) => {
    const res = await sendPrompt(jsonRequest(body), ctx("sigi"));

    expect(res.status).toBe(400);
    expect(gatewayRpc).not.toHaveBeenCalled();
  });

  it("rejects prompts above the size limit", async () => {
    const res = await sendPrompt(
      jsonRequest({ message: "x".repeat(MAX_PROMPT_CHARS + 1) }),
      ctx("sigi"),
    );

    expect(res.status).toBe(413);
    expect(gatewayRpc).not.toHaveBeenCalled();
  });

  it("reports a Gateway failure as 502 with the Gateway's message", async () => {
    gatewayRpc.mockRejectedValue(new Error("missing scope: operator.write"));

    const res = await sendPrompt(jsonRequest({ message: "hi" }), ctx("sigi"));

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "missing scope: operator.write" });
  });
});
