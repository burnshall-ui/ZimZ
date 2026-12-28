import { NextResponse } from "next/server";
import { gatewayRpc } from "@/src/lib/openclawGateway";
import { AGENT_ID_PATTERN, mainSessionKey } from "@/src/lib/agentPrompt";
import { toChatMessages } from "@/src/lib/agentChat";

interface ParamsContext {
  params: Promise<{ id: string }>;
}

export const runtime = "nodejs";

/** Raw entries, tool calls included, so fewer messages than this come out. */
const HISTORY_LIMIT = 60;

// ──────────────────────────────────────────────
// GET /api/agents/[id]/messages → chat.history of the agent's main session
// Only prompts and visible replies leave the server, no thinking or tool data.
// ──────────────────────────────────────────────

export async function GET(_request: Request, context: ParamsContext) {
  const { id } = await context.params;

  if (!id || !AGENT_ID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Invalid agent id" }, { status: 400 });
  }

  try {
    const result = await gatewayRpc("chat.history", {
      sessionKey: mainSessionKey(id),
      limit: HISTORY_LIMIT,
    });
    return NextResponse.json({ messages: toChatMessages(result) });
  } catch (error) {
    console.error("[/api/agents/[id]/messages GET] Gateway RPC failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load messages" },
      { status: 502 },
    );
  }
}
