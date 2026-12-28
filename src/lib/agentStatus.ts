import type { AgentStatus } from "@/src/types/agent";

/** One source for status names and colors, so the HUD always matches the robots. */
export const agentStatus: Record<AgentStatus, { label: string; color: string }> = {
  working: { label: "Working", color: "#19ecab" },
  collaborating: { label: "Collaborating", color: "#bb72ff" },
  waiting: { label: "Waiting", color: "#ffab21" },
  idle: { label: "Idle", color: "#8497b2" },
};
