import { describe, expect, it } from "vitest";
import {
  MAX_MSG_BYTES,
  encodeMsg,
  isRoomId,
  newRoomId,
  parseMsg,
  type Msg,
} from "./protocol";

const ALL: Msg[] = [
  { t: "hello" },
  { t: "ready" },
  { t: "fallback" },
  { t: "tilt", b: 12.5, g: -3 },
  { t: "shake" },
  { t: "bye" },
  { t: "full" },
];

describe("parseMsg", () => {
  it.each(["hello", "ready", "fallback", "shake", "bye", "full"])(
    "parses a %s message",
    (t) => {
      expect(parseMsg(JSON.stringify({ t }))).toEqual({ t });
    },
  );

  it("parses a tilt message", () => {
    expect(parseMsg('{"t":"tilt","b":12.5,"g":-3}')).toEqual({ t: "tilt", b: 12.5, g: -3 });
  });

  it("clamps tilt numbers to +/-180", () => {
    expect(parseMsg('{"t":"tilt","b":9999,"g":-9999}')).toEqual({ t: "tilt", b: 180, g: -180 });
  });

  it("strips extra fields", () => {
    expect(parseMsg('{"t":"shake","x":1}')).toStrictEqual({ t: "shake" });
  });

  it.each([
    ["invalid JSON", "not json"],
    ["an unknown type", '{"t":"explode"}'],
    ["a string tilt value", '{"t":"tilt","b":"1","g":2}'],
    ["a null tilt value", '{"t":"tilt","b":null,"g":1}'],
    ["a JSON null", "null"],
    ["a non-string input", new ArrayBuffer(4)],
    ["an oversized string", JSON.stringify({ t: "shake", pad: "x".repeat(MAX_MSG_BYTES) })],
  ])("returns null for %s", (_label, raw) => {
    expect(parseMsg(raw)).toBeNull();
  });
});

describe("encodeMsg", () => {
  it.each(ALL)("round-trips %j", (m) => {
    expect(parseMsg(encodeMsg(m))).toEqual(m);
  });
});

describe("room ids", () => {
  it("generates url-safe 22 character ids", () => {
    expect(newRoomId()).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it("generates distinct ids", () => {
    const ids = new Set(Array.from({ length: 1000 }, newRoomId));
    expect(ids.size).toBe(1000);
  });

  it("accepts generated ids", () => {
    expect(isRoomId(newRoomId())).toBe(true);
  });

  it("rejects malformed ids", () => {
    expect(isRoomId("")).toBe(false);
    expect(isRoomId("abc")).toBe(false);
    expect(isRoomId("a".repeat(21) + "/")).toBe(false);
    expect(isRoomId("a".repeat(23))).toBe(false);
  });
});
