import type { AgentStatus } from "@/src/types/agent";

export interface StatusLight {
  /** Brightness of the lit parts on robot, chair and desk. 1 is the full status color. */
  lamp: number;
  /** Strength of the light pool on the platform around the chair. */
  pool: number;
}

const steady: Record<AgentStatus, StatusLight> = {
  working: { lamp: 1, pool: 0.6 },
  collaborating: { lamp: 1, pool: 0.65 },
  waiting: { lamp: 0.85, pool: 0.55 },
  // Clearly off duty: the difference has to show in brightness, not only in color.
  idle: { lamp: 0.4, pool: 0.08 },
};

/** Light of a station. Only "waiting" moves: it breathes slowly, because it needs you. */
export function statusLight(status: AgentStatus, seconds: number, still: boolean): StatusLight {
  const { lamp, pool } = steady[status];
  if (status !== "waiting" || still) return { lamp, pool };
  const wave = Math.sin(seconds * Math.PI);
  return { lamp: lamp + 0.15 * wave, pool: pool + 0.25 * wave };
}
