// ──────────────────────────────────────────────
// Shared pieces of the "prompt an agent" flow.
// Kept outside the route file: Next.js only allows HTTP handlers and route
// config as exports there.
// ──────────────────────────────────────────────

/** Upper bound for one prompt from the dashboard. Long pastes belong in a file. */
export const MAX_PROMPT_CHARS = 20_000;

/**
 * OpenClaw normalizes agent ids to lowercase slugs. Checking the shape keeps a
 * crafted id from smuggling extra segments into the session key.
 */
export const AGENT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/** Params for chat.send. The Gateway rejects unknown fields, so keep this exact. */
export interface GatewayChatSendParams {
  sessionKey: string;
  agentId: string;
  message: string;
  idempotencyKey: string;
}

/** chat.send acknowledges admission; the reply itself streams in as events. */
export interface GatewayChatSendAck {
  status?: string;
  runId?: string;
  runStarted?: boolean;
}

/** Every agent has a fixed main session: agent:<agentId>:main */
export function mainSessionKey(agentId: string): string {
  return `agent:${agentId}:main`;
}
