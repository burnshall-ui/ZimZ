import { NextResponse } from "next/server";
import { gatewayRpc } from "@/src/lib/openclawGateway";
import { APPROVAL_DECISIONS, type ApprovalDecision, type ApprovalKind } from "@/src/lib/approvalEvents";

interface ParamsContext {
  params: Promise<{ id: string }>;
}

export const runtime = "nodejs";

const APPROVAL_ID = /^[\w:.-]{1,200}$/;

// ──────────────────────────────────────────────
// POST /api/approvals/[id] { kind, decision } → approval.resolve
// Only "allow-once" and "deny". A lasting "allow-always" changes what the agent
// may do from then on and does not belong on a button that is quickly tapped.
// ──────────────────────────────────────────────

export async function POST(request: Request, context: ParamsContext) {
  const { id } = await context.params;
  if (!APPROVAL_ID.test(id)) {
    return NextResponse.json({ error: "Invalid approval id" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as { kind?: unknown; decision?: unknown } | null;
  const kind = body?.kind as ApprovalKind;
  const decision = body?.decision as ApprovalDecision;
  if (kind !== "exec" && kind !== "plugin") {
    return NextResponse.json({ error: "Unknown approval kind" }, { status: 400 });
  }
  if (!APPROVAL_DECISIONS.includes(decision)) {
    return NextResponse.json({ error: "Decision must be allow-once or deny" }, { status: 400 });
  }

  try {
    // The first answer wins. The Gateway returns what was really recorded.
    const result = await gatewayRpc<unknown>("approval.resolve", { id, kind, decision });
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    console.error("[/api/approvals/[id] POST] Gateway RPC failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to send the decision" },
      { status: 502 },
    );
  }
}
