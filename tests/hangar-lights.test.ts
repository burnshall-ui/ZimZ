import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HALL_VIEWS, HALL_WALL } from "@/src/lib/hallBackdrop";
import { energyRing, hangarLights, KIND, panoramaAngles, type ViewName } from "@/src/lib/hangarLights";

describe.each<ViewName>(["tall", "wide"])("hangar lights, %s view", (view) => {
  const lights = hangarLights(view, HALL_WALL);

  it("stays a handful, only lights that can be seen", () => {
    expect(lights.length).toBeGreaterThan(20);
    expect(lights.length).toBeLessThan(70);
  });

  it("stands behind the windows, outside the room", () => {
    for (const { position: [x, , z] } of lights) expect(Math.hypot(x, z)).toBeGreaterThan(HALL_WALL + 3);
  });

  it("uses the numbers the picture was cut with", () => {
    const script = readFileSync("tools/backdrop/fit_hangar.py", "utf8");
    const span = Number(script.match(/^SPAN = ([\d.]+)/m)![1]);
    const [side, low, high, top] = script.match(new RegExp(`"${view}": \\((.*?)\\(`))![1].split(",").map(Number);
    expect(panoramaAngles(view, 1, 0)).toEqual([expect.closeTo(span / 2), top]);
    expect([side, low, high]).toEqual([HALL_VIEWS[view].yaw, ...HALL_VIEWS[view].pitch]);
  });

  it("keeps the energy ring inside the picture", () => {
    const [u, v, ru, rv] = energyRing(view);
    expect(u - ru).toBeGreaterThan(0);
    expect(u + ru).toBeLessThan(1);
    expect(v - rv).toBeGreaterThan(0);
    expect(v + rv).toBeLessThan(1);
  });
});

it("only welds where the ship is in sight, and its sparks keep the beat", () => {
  expect(hangarLights("wide", HALL_WALL).some((l) => l.kind === KIND.weld)).toBe(false);
  const lights = hangarLights("tall", HALL_WALL);
  const welds = lights.filter((l) => l.kind === KIND.weld);
  expect(welds).toHaveLength(2);
  for (const spark of lights.filter((l) => l.kind === KIND.spark)) {
    expect(welds.some((w) => w.phase === spark.phase && w.period === spark.period)).toBe(true);
  }
});
