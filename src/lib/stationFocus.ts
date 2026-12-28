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

/** Input is the camera position in station-local coordinates. The seated
 * torso and neck together contribute another 37 degrees in the listen pose. */
export function chairYaw(x: number, z: number, progress: number) {
  const target = Math.atan2(x, z - 0.246) - Math.PI + 37 * Math.PI / 180;
  return target * ramp((progress - 0.16) / 0.84);
}
