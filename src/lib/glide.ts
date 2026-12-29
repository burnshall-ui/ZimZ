/** Several values moving together, for example a camera position and target. */
export interface Glide {
  value: number[];
  velocity: number[];
}

export function restAt(goal: number[]): Glide {
  return { value: [...goal], velocity: goal.map(() => 0) };
}

/**
 * One step of a critically damped spring, solved exactly, so the result does
 * not depend on the frame rate. It eases in and out and never overshoots from
 * rest. The velocity carries over, so a goal that changes on the way bends the
 * movement instead of jolting it. About 95 % of the way is done after
 * 2.4 × `smoothTime` seconds.
 */
export function glideStep(from: Glide, goal: number[], dt: number, smoothTime: number): Glide {
  const omega = 2 / smoothTime;
  const decay = Math.exp(-omega * dt);
  const value: number[] = [];
  const velocity: number[] = [];
  goal.forEach((target, i) => {
    const distance = from.value[i] - target;
    const push = from.velocity[i] + omega * distance;
    value.push(target + (distance + push * dt) * decay);
    velocity.push((from.velocity[i] - omega * push * dt) * decay);
  });
  return { value, velocity };
}
