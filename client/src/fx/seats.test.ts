import { describe, expect, it } from "vitest";
import { slotAngle } from "./seats";

describe("seating plan", () => {
  it("puts you at the bottom and the next player on your right, round anticlockwise", () => {
    // 4 places, you in place 2: you at the bottom (90°), then right (0°), top (-90°), left (-180°)
    expect([2, 3, 0, 1].map((slot) => slotAngle(slot, 2, 4))).toEqual([90, 0, -90, -180]);
  });
});
