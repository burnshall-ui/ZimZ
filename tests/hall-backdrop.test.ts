import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HALL_FLOOR, HALL_VIEWS, HALL_WALL, hallMesh, hallPoint } from "@/src/lib/hallBackdrop";

const views = Object.entries(HALL_VIEWS);

describe("hall backdrop", () => {
  it.each(views)("%s: never rises into the room or in front of the windows", (_, view) => {
    const { positions } = hallMesh(view, HALL_WALL);
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = positions.slice(i, i + 3);
      expect(y).toBeGreaterThanOrEqual(HALL_FLOOR - 1e-6);
      // Where it could be seen through the glass it has to stand behind it.
      if (y > 0) expect(Math.hypot(x, z)).toBeGreaterThan(HALL_WALL);
    }
  });

  it("keeps the picture's sides: right in the picture is right in the room", () => {
    expect(hallPoint(HALL_VIEWS.wide, 30, -10)[0]).toBeGreaterThan(0);
    expect(hallPoint(HALL_VIEWS.wide, -30, -10)[0]).toBeLessThan(0);
  });

  it("grows with the room", () => {
    const small = hallMesh(HALL_VIEWS.tall, HALL_WALL).positions;
    const large = hallMesh(HALL_VIEWS.tall, 2 * HALL_WALL).positions;
    expect(large[100]).toBeCloseTo(2 * small[100]);
  });

  it.each(views)("%s: matches the camera the picture was rendered with", (name, view) => {
    const script = readFileSync("tools/blender/hall_backdrop.py", "utf8");
    const line = script.split("\n").find((l) => l.trim().startsWith(`"${name}": dict(`))!;
    const [x, y, z, yaw, low, high] = line.match(/-?\d+(\.\d+)?/g)!.map(Number);
    // Blender has z up and y away from the camera.
    expect([x, z, -y]).toEqual(view.eye);
    expect([yaw, low, high]).toEqual([view.yaw, ...view.pitch]);
  });
});
