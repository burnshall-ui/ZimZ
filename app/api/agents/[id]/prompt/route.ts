import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { gatewayRpc } from "@/src/lib/openclawGateway";
import {
  AGENT_ID_PATTERN,
  MAX_PROMPT_CHARS,
  mainSessionKey,
  type GatewayChatSendAck,
  type GatewayChatSendParams,
} from "@/src/lib/agentPrompt";

interface ParamsContext {
  params: Promise<{ id: string }>;
}

export const runtime = "nodejs";

// ──────────────────────────────────────────────
// POST /api/agents/[id]/prompt → chat.send into the agent's main session
// The answer is not part of the response: it arrives over /api/events as
// lifecycle and assistant events, which is what drives the Control Room.
// ──────────────────────────────────────────────

export async function POST(request: Request, context: ParamsContext) {
  const { id } = await context.params;

  if (!id || !AGENT_ID_PATTERN.test(id)) {
    return NextResponse.json({ error: "Invalid agent id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }

  const raw = (body as { message?: unknown } | null)?.message;
  const message = typeof raw === "string" ? raw.trim() : "";

  if (!message) {
    return NextResponse.json({ error: "Message is required" }, { status: 400 });
  }
  if (message.length > MAX_PROMPT_CHARS) {
    return NextResponse.json(
      { error: `Message is longer than ${MAX_PROMPT_CHARS} characters` },
      { status: 413 },
    );
  }

  try {
    const ack = await gatewayRpc<GatewayChatSendAck>("chat.send", {
      sessionKey: mainSessionKey(id),
      agentId: id,
      message,
      // A fresh key per click: the Gateway dedupes transport retries of the
      // same send, while two identical prompts typed on purpose both go out.
      idempotencyKey: randomUUID(),
    } satisfies GatewayChatSendParams);

    return NextResponse.json(
      { ok: true, agentId: id, runId: ack?.runId, status: ack?.status },
      { status: 202 },
    );
  } catch (error) {
    console.error("[/api/agents/[id]/prompt POST] Gateway RPC failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to send prompt" },
      { status: 502 },
    );
  }
}
