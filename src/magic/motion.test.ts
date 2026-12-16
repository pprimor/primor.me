import { describe, expect, it } from "vitest";
import { createShakeDetector, smoothStep, tiltToRotation } from "./motion";

describe("tiltToRotation", () => {
  it("maps beta and gamma to x and y", () => {
    const r = tiltToRotation(10, 10, false);
    expect(r.x).toBeCloseTo(-5);
    expect(r.y).toBeCloseTo(7);
  });
  it("clamps to 28 degrees", () => {
    const r = tiltToRotation(100, -100, false);
    expect(r.x).toBeCloseTo(-28);
    expect(r.y).toBeCloseTo(-28);
  });
  it("clamps to 4 degrees when motion is reduced", () => {
    const r = tiltToRotation(100, 100, true);
    expect(r.x).toBeCloseTo(-4);
    expect(r.y).toBeCloseTo(4);
  });
});

describe("smoothStep", () => {
  it("moves 15% of the way by default", () => {
    expect(smoothStep(0, 10)).toBeCloseTo(1.5);
  });
  it("accepts a factor", () => {
    expect(smoothStep(0, 10, 0.5)).toBeCloseTo(5);
  });
});

describe("createShakeDetector", () => {
  it("fires above threshold, respects cooldown", () => {
    const shake = createShakeDetector();
    expect(shake(19, 0)).toBe(true);
    expect(shake(19, 500)).toBe(false);
    expect(shake(19, 1300)).toBe(true);
    expect(shake(17, 5000)).toBe(false);
  });
});
