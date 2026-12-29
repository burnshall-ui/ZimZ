import { NextResponse } from "next/server";
import { gatewayRpc } from "@/src/lib/openclawGateway";
import { toApproval, type Approval, type ApprovalKind } from "@/src/lib/approvalEvents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function pending(kind: ApprovalKind): Promise<Approval[]> {
  const result = await gatewayRpc<unknown>(`${kind}.approval.list`, {});
  const rows = Array.isArray(result) ? result : [];
  return rows.map((row) => toApproval(kind, row)).filter((a): a is Approval => a !== null);
}

// ──────────────────────────────────────────────
// GET /api/approvals → everything that waits for a decision right now
// Events only tell about new requests, this covers those from before.
// ──────────────────────────────────────────────

export async function GET() {
  try {
    const [exec, plugin] = await Promise.all([pending("exec"), pending("plugin")]);
    return NextResponse.json({ approvals: [...exec, ...plugin] });
  } catch (error) {
    console.error("[/api/approvals GET] Gateway RPC failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to list approvals" },
      { status: 502 },
    );
  }
}
