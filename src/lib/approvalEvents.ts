// ──────────────────────────────────────────────
// Approval events → "waiting"
//
// When an agent needs an operator decision the Gateway broadcasts
// exec.approval.requested / plugin.approval.requested with { id, request }.
// The matching *.resolved event carries the same id. This is the real source
// for the "waiting" status the Control Room shows in amber.
// ──────────────────────────────────────────────

import type { Agent } from "@/src/types/agent";

const REQUESTED = new Set(["exec.approval.requested", "plugin.approval.requested"]);
const RESOLVED = new Set(["exec.approval.resolved", "plugin.approval.resolved"]);

type Dict = Record<string, unknown>;

const asDict = (v: unknown): Dict | undefined =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Dict) : undefined;

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

/** "agent:<agentId>:<rest>" → agentId */
export function agentIdFromSessionKey(sessionKey: unknown): string | undefined {
  const key = str(sessionKey);
  if (!key) return undefined;
  const parts = key.split(":");
  return parts.length >= 2 && parts[0] === "agent" && parts[1] ? parts[1] : undefined;
}

export type ApprovalKind = "exec" | "plugin";

/** One decision an agent is waiting for. */
export interface Approval {
  id: string;
  kind: ApprovalKind;
  agentId: string;
  /** Exactly what will run or happen, with hidden characters made visible. */
  action: string;
  cwd?: string;
  warnings: string[];
  expiresAt?: number;
}

export const APPROVAL_DECISIONS = ["allow-once", "deny"] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

/**
 * Control, zero-width and text direction characters can make a command look
 * like a different one. Spell them out, so you decide on what really runs.
 */
export function revealHidden(text: string): string {
  return text.replace(
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g,
    (char) => `\\u{${char.charCodeAt(0).toString(16)}}`,
  );
}

const texts = (v: unknown): string[] =>
  (Array.isArray(v) ? v : [v]).map(str).filter((t): t is string => t !== undefined);

/** Gateway record (event payload or list entry) → Approval, or null without id or agent. */
export function toApproval(kind: ApprovalKind, record: unknown): Approval | null {
  const p = asDict(record);
  const id = str(p?.id);
  const request = asDict(p?.request);
  const agentId =
    str(request?.agentId) ??
    agentIdFromSessionKey(request?.sessionKey) ??
    str(p?.agentId) ??
    agentIdFromSessionKey(p?.sessionKey);
  if (!p || !id || !agentId) return null;

  const action =
    str(request?.command) ??
    str(request?.rawCommand) ??
    [...texts(request?.title), ...texts(request?.description)].join("\n");
  return {
    id,
    kind,
    agentId,
    action: revealHidden(action),
    cwd: str(request?.cwd),
    warnings: [
      ...texts(request?.warningText),
      ...texts(asDict(request?.commandAnalysis)?.warningLines),
    ].map(revealHidden),
    expiresAt: typeof p.expiresAtMs === "number" ? p.expiresAtMs : undefined,
  };
}

export type ApprovalChange =
  | { kind: "requested"; approval: Approval }
  | { kind: "resolved"; approvalId: string };

/** Classify a Gateway event as an approval change, or return null. */
export function parseApprovalEvent(event: string, payload: unknown): ApprovalChange | null {
  if (RESOLVED.has(event)) {
    const approvalId = str(asDict(payload)?.id);
    return approvalId ? { kind: "resolved", approvalId } : null;
  }
  if (!REQUESTED.has(event)) return null;
  const approval = toApproval(event.startsWith("plugin.") ? "plugin" : "exec", payload);
  return approval ? { kind: "requested", approval } : null;
}

/** Show agents with an open approval as waiting, whatever else they do. */
export function withApprovals(agents: Agent[], approvals: Approval[]): Agent[] {
  if (approvals.length === 0) return agents;
  return agents.map((agent) => {
    const open = approvals.find((a) => a.agentId === agent.id);
    return open
      ? { ...agent, status: "waiting" as const, currentTask: `Waiting for your OK: ${open.action.slice(0, 80)}` }
      : agent;
  });
}
