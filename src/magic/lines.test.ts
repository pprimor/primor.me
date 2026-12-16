import { describe, expect, it } from "vitest";
import { lines, shakeLine } from "./lines";

describe("shakeLine", () => {
  it("escalates then settles", () => {
    expect([0, 1, 2, 3, 4, 5].map(shakeLine)).toEqual([
      "Please stop.",
      "I had just got settled.",
      "Fine. Again.",
      "You're enjoying this.",
      "You're enjoying this.",
      "You're enjoying this.",
    ]);
  });
});

describe("lines", () => {
  it("has the spec copy", () => {
    expect(lines.hello).toBe("Oh. Hello, phone.");
    expect(lines.copied).toBe("Copied. I'll pretend I didn't see.");
    expect(lines.phoneFull.length).toBeGreaterThan(0);
  });
});
