// ──────────────────────────────────────────────
// Approval events → "waiting"
//
// When an agent needs an operator decision the Gateway broadcasts
// exec.approval.requested / plugin.approval.requested with { id, request }.
// The matching *.resolved event carries the same id. This is the real source
// for the "waiting" status the Control Room shows in amber.
// ──────────────────────────────────────────────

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

export type ApprovalChange =
  | { kind: "requested"; approvalId: string; agentId: string; summary: string }
  | { kind: "resolved"; approvalId: string };

/** Classify a Gateway event as an approval change, or return null. */
export function parseApprovalEvent(event: string, payload: unknown): ApprovalChange | null {
  const p = asDict(payload);
  const approvalId = str(p?.id);
  if (!p || !approvalId) return null;

  if (RESOLVED.has(event)) return { kind: "resolved", approvalId };
  if (!REQUESTED.has(event)) return null;

  const request = asDict(p.request);
  const agentId =
    str(request?.agentId) ??
    agentIdFromSessionKey(request?.sessionKey) ??
    str(p.agentId) ??
    agentIdFromSessionKey(p.sessionKey);
  if (!agentId) return null;

  const what = str(request?.command) ?? str(request?.rawCommand) ?? str(request?.title);
  const summary = what
    ? `Awaiting approval: ${what.length > 60 ? `${what.slice(0, 57)}…` : what}`
    : "Awaiting approval";

  return { kind: "requested", approvalId, agentId, summary };
}
