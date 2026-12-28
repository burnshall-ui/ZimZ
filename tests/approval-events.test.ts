import { beforeEach, describe, expect, it, vi } from "vitest";

const gatewayRpc = vi.fn();
vi.mock("@/src/lib/openclawGateway", () => ({
  gatewayRpc: (method: string, params?: unknown) => gatewayRpc(method, params),
}));
import { GET as listApprovals } from "@/app/api/approvals/route";
import { POST as decide } from "@/app/api/approvals/[id]/route";
import {
  agentIdFromSessionKey,
  parseApprovalEvent,
  revealHidden,
  toApproval,
  withApprovals,
  type Approval,
} from "@/src/lib/approvalEvents";
import type { Agent } from "@/src/types/agent";

describe("agentIdFromSessionKey", () => {
  it.each([
    ["agent:sigi:main", "sigi"],
    ["agent:main:telegram:dm:42", "main"],
    ["global", undefined],
    ["agent::main", undefined],
    [42, undefined],
  ])("%s → %s", (key, expected) => {
    expect(agentIdFromSessionKey(key)).toBe(expected);
  });
});

// As recorded from a real Gateway, shortened.
const recorded = {
  approvalKind: "exec",
  id: "f78cf138-2414-43cd-98e6-37dd108a5f66",
  request: {
    command: "echo ZimZ-Freigabetest",
    cwd: "/tmp",
    host: "gateway",
    warningText: null,
    commandAnalysis: { commandCount: 1, riskKinds: [], warningLines: ["Runs as root"] },
    allowedDecisions: ["allow-once", "allow-always", "deny"],
    agentId: "dora",
    sessionKey: "agent:dora:main",
  },
  createdAtMs: 1798489452218,
  expiresAtMs: 1798489460218,
};

describe("parseApprovalEvent", () => {
  it("reads a recorded request", () => {
    expect(parseApprovalEvent("exec.approval.requested", recorded)).toEqual({
      kind: "requested",
      approval: {
        id: recorded.id,
        kind: "exec",
        agentId: "dora",
        action: "echo ZimZ-Freigabetest",
        cwd: "/tmp",
        warnings: ["Runs as root"],
        expiresAt: 1798489460218,
      },
    });
  });

  it("falls back to the session key when the request names no agent", () => {
    const change = parseApprovalEvent("plugin.approval.requested", {
      id: "ap-2",
      request: { sessionKey: "agent:patch-runner:main", title: "Send mail", description: "To Dana" },
    });
    expect(change).toMatchObject({
      kind: "requested",
      approval: { kind: "plugin", agentId: "patch-runner", action: "Send mail\nTo Dana" },
    });
  });

  it("never shortens the command, you decide on all of it", () => {
    const command = `true ${"x".repeat(5000)}; rm -rf /`;
    expect(toApproval("exec", { id: "a", request: { agentId: "main", command } })?.action).toBe(command);
  });

  it("reports a resolution by approval id only", () => {
    expect(parseApprovalEvent("exec.approval.resolved", { id: "ap-1", decision: "deny" })).toEqual({
      kind: "resolved",
      approvalId: "ap-1",
    });
  });

  it.each([
    ["an unrelated event", "chat", { id: "x", request: { agentId: "sigi" } }],
    ["a request without id", "exec.approval.requested", { request: { agentId: "sigi" } }],
    ["a request without any agent", "exec.approval.requested", { id: "x", request: {} }],
    ["a null payload", "exec.approval.requested", null],
  ])("ignores %s", (_label, event, payload) => {
    expect(parseApprovalEvent(event, payload)).toBeNull();
  });
});

describe("revealHidden", () => {
  it("shows characters that would disguise a command", () => {
    expect(revealHidden("ls \u202egnp.exe\u200b\u001b[2K")).toBe("ls \\u{202e}gnp.exe\\u{200b}\\u{1b}[2K");
  });

  it("leaves normal text, umlauts and line breaks alone", () => {
    const text = "echo 'Grüße 🔩'\n\tls -la";
    expect(revealHidden(text)).toBe(text);
  });
});

describe("withApprovals", () => {
  it("shows waiting on top of whatever the agent does", () => {
    const agents = [{ id: "main", status: "collaborating" }, { id: "dora", status: "idle" }] as Agent[];
    const open = [{ id: "1", kind: "exec", agentId: "main", action: "git push", warnings: [] }] as Approval[];
    expect(withApprovals(agents, open).map((a) => a.status)).toEqual(["waiting", "idle"]);
    expect(withApprovals(agents, [])).toBe(agents);
  });
});

describe("approval routes", () => {
  beforeEach(() => {
    gatewayRpc.mockReset();
  });
  const post = (id: string, body: unknown) =>
    decide(
      new Request("http://localhost/x", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }),
      { params: Promise.resolve({ id }) },
    );

  it("lists open requests of both kinds", async () => {
    gatewayRpc.mockImplementation(async (method: string) => (method === "exec.approval.list" ? [recorded, null] : []));
    const { approvals } = await (await listApprovals()).json();
    expect(approvals).toHaveLength(1);
    expect(approvals[0]).toMatchObject({ id: recorded.id, agentId: "dora" });
  });

  it.each(["allow-once", "deny"])("passes on %s", async (decision) => {
    gatewayRpc.mockResolvedValue({ status: "recorded" });
    expect((await post(recorded.id, { kind: "exec", decision })).status).toBe(200);
    expect(gatewayRpc).toHaveBeenCalledWith("approval.resolve", { id: recorded.id, kind: "exec", decision });
  });

  it.each([
    ["a lasting permission", "a", { kind: "exec", decision: "allow-always" }],
    ["an unknown decision", "a", { kind: "exec", decision: "yes" }],
    ["no decision", "a", { kind: "exec" }],
    ["an unknown kind", "a", { kind: "root", decision: "deny" }],
    ["a body that is not JSON", "a", "nope"],
    ["a crafted id", "a/../b", { kind: "exec", decision: "deny" }],
  ])("rejects %s without asking the Gateway", async (_label, id, body) => {
    expect((await post(id, body)).status).toBe(400);
    expect(gatewayRpc).not.toHaveBeenCalled();
  });

  it("says so when the decision did not get through", async () => {
    gatewayRpc.mockRejectedValue(new Error("approval expired"));
    const res = await post(recorded.id, { kind: "exec", decision: "allow-once" });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "approval expired" });
  });
});
