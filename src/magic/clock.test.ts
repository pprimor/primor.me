import { describe, expect, it } from "vitest";
import { createVisibleClock } from "./clock";

describe("createVisibleClock", () => {
  it("is due once the limit of visible time passes", () => {
    const c = createVisibleClock(10_000);
    c.visible(0);
    expect(c.isDue(9999)).toBe(false);
    expect(c.isDue(10_000)).toBe(true);
  });
  it("does not count hidden time", () => {
    const c = createVisibleClock(10_000);
    c.visible(0);
    c.hidden(4000);
    c.visible(60_000);
    expect(c.isDue(65_999)).toBe(false);
    expect(c.isDue(66_000)).toBe(true);
  });
  it("ignores hidden before any visible", () => {
    const c = createVisibleClock(10_000);
    c.hidden(100);
    expect(c.isDue(200)).toBe(false);
  });
});
