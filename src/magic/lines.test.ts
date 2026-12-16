import { describe, expect, it } from "vitest";
import { lines, shakeLine, shakeReach } from "./lines";

describe("shakeLine", () => {
  it("escalates, gives up, then goes quiet", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(shakeLine)).toEqual([
      "Please stop.",
      "I had just got settled.",
      "Fine. Again.",
      "You're enjoying this.",
      "I'm getting dizzy.",
      "This is not what a portfolio is for.",
      "Last one. I mean it.",
      "That's it. I'm not moving.",
    ]);
    expect(shakeLine(8)).toBeNull();
    expect(shakeLine(100)).toBeNull();
  });

  it("treats a negative count as the first shake", () => {
    expect(shakeLine(-1)).toBe("Please stop.");
  });
});

describe("shakeReach", () => {
  it("spreads down the page two shakes at a time", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(shakeReach)).toEqual([1, 1, 2, 2, 3, 3, 4]);
  });

  it("stops moving once the page says it won't", () => {
    expect(shakeLine(7)).toBe("That's it. I'm not moving.");
    expect([7, 8, 20].map(shakeReach)).toEqual([0, 0, 0]);
    expect(shakeReach(-1)).toBe(1);
  });
});

describe("lines", () => {
  it("has the spec copy", () => {
    expect(lines.hello).toBe("Oh. Hello, phone.");
    expect(lines.copied).toBe("Copied. I'll pretend I didn't see.");
    expect(lines.phoneFull.length).toBeGreaterThan(0);
  });
});
