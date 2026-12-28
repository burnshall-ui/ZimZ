import { describe, expect, it } from "vitest";
import { agentIdFromSessionKey, parseApprovalEvent } from "@/src/lib/approvalEvents";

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

describe("parseApprovalEvent", () => {
  it("maps an exec approval request to the requesting agent", () => {
    const change = parseApprovalEvent("exec.approval.requested", {
      id: "ap-1",
      request: { agentId: "sigi", command: "git push origin main" },
    });
    expect(change).toEqual({
      kind: "requested",
      approvalId: "ap-1",
      agentId: "sigi",
      summary: "Awaiting approval: git push origin main",
    });
  });

  it("falls back to the session key when the request names no agent", () => {
    const change = parseApprovalEvent("plugin.approval.requested", {
      id: "ap-2",
      request: { sessionKey: "agent:patch-runner:main" },
    });
    expect(change).toMatchObject({ kind: "requested", agentId: "patch-runner", summary: "Awaiting approval" });
  });

  it("shortens long commands", () => {
    const change = parseApprovalEvent("exec.approval.requested", {
      id: "ap-3",
      request: { agentId: "sigi", command: "x".repeat(200) },
    });
    expect(change?.kind === "requested" && change.summary.length).toBeLessThanOrEqual(80);
  });

  it("reports a resolution by approval id only", () => {
    expect(parseApprovalEvent("exec.approval.resolved", { id: "ap-1", decision: "allow" })).toEqual({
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
