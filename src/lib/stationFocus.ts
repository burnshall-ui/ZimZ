/** Selection is independent of gateway status. Opening and closing share one timeline. */
export function focusStep(previous: number, selected: boolean, dt: number, reduced: boolean) {
  if (reduced) return selected ? 1 : 0;
  const delta = Math.min(0.08, Math.max(0, dt)) / 1.2;
  return Math.min(1, Math.max(0, previous + (selected ? delta : -delta)));
}

export function ramp(x: number) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/** Chair angle to face a point in station-local coordinates. The seated
 * torso and neck together contribute another 37 degrees in the listen pose. */
export function chairTarget(x: number, z: number) {
  return Math.atan2(x, z - 0.246) - Math.PI + 37 * Math.PI / 180;
}

/** Share of that angle already turned at this point of the timeline. */
export function chairShare(progress: number) {
  return ramp((progress - 0.16) / 0.84);
}

/** The same angle as `target`, as few degrees as possible away from `current`. */
export function nearestTurn(target: number, current: number) {
  const full = 2 * Math.PI;
  return target - full * Math.round((target - current) / full);
}

/** Raising the arm, once the agent faces you, and lowering it after your decision. */
export function raiseStep(previous: number, up: boolean, dt: number, still: boolean) {
  if (still) return up ? 1 : 0;
  const delta = Math.min(0.08, Math.max(0, dt)) / 0.8;
  return Math.min(1, Math.max(0, previous + (up ? delta : -delta)));
}

/** Seconds the asking agent speaks before the other one answers. */
export const QUESTION_SECONDS = 3.2;

export function isSpeaking(role: "asks" | "answers", seconds: number) {
  return role === "asks" ? seconds < QUESTION_SECONDS : seconds >= QUESTION_SECONDS;
}
