import { describe, expect, it } from "vitest";
import {
  BUDGET_PER_SOCKET,
  BUDGET_PER_WINDOW,
  BUDGET_WINDOW_MS,
  PHONE_GRACE_MS,
  dueDeadlines,
  newBudget,
  nextAlarm,
  spend,
  decideGraceExpired,
  decideJoin,
  decideLeave,
  shouldRelay,
  type Attachment,
} from "./room-logic";
import type { Msg } from "./protocol";

const desk: Attachment = { role: "desk", token: "d" };
const phoneA: Attachment = { role: "phone", token: "A" };
const phoneB: Attachment = { role: "phone", token: "B" };

describe("decideJoin", () => {
  it("accepts a desk into an empty room", () => {
    expect(decideJoin([], desk)).toEqual({
      kind: "accept",
      notifyDesk: null,
      cancelGrace: false,
    });
  });

  it("refuses a second desk", () => {
    expect(decideJoin([desk], { role: "desk", token: "d2" })).toEqual({
      kind: "refuse",
      reason: "desk-taken",
    });
  });

  it("refuses a phone when there is no desk", () => {
    expect(decideJoin([], phoneA)).toEqual({ kind: "refuse", reason: "no-desk" });
  });

  it("accepts a phone when the desk is present and tells the desk", () => {
    expect(decideJoin([desk], phoneA)).toEqual({
      kind: "accept",
      notifyDesk: { t: "hello" },
      cancelGrace: true,
    });
  });

  it("refuses a second phone with a different token", () => {
    expect(decideJoin([desk, phoneA], phoneB)).toEqual({
      kind: "refuse",
      reason: "full",
    });
  });

  it("replaces a stale phone socket with the same token", () => {
    expect(decideJoin([desk, phoneA], phoneA)).toEqual({
      kind: "replace",
      notifyDesk: null,
      cancelGrace: true,
    });
  });
});

describe("decideLeave", () => {
  it("starts the grace period when the phone leaves and the desk remains", () => {
    expect(decideLeave([desk], phoneA)).toEqual({
      kind: "phone-grace",
      graceMs: 10000,
    });
    expect(PHONE_GRACE_MS).toBe(10000);
  });

  it("tells the phone when the desk leaves", () => {
    expect(decideLeave([phoneA], desk)).toEqual({
      kind: "desk-gone",
      notifyPhone: { t: "bye" },
    });
  });

  it("does nothing when the last socket leaves", () => {
    expect(decideLeave([], desk)).toEqual({ kind: "nothing" });
    expect(decideLeave([], phoneA)).toEqual({ kind: "nothing" });
  });
});

describe("decideGraceExpired", () => {
  it("says bye to a lone desk", () => {
    expect(decideGraceExpired([desk])).toEqual({ t: "bye" });
  });
  it("does nothing if a phone is back", () => {
    expect(decideGraceExpired([desk, phoneA])).toBeNull();
  });
  it("does nothing with nobody present", () => {
    expect(decideGraceExpired([])).toBeNull();
  });
});

describe("shouldRelay", () => {
  const msgs: Record<string, Msg> = {
    hello: { t: "hello" },
    ready: { t: "ready" },
    fallback: { t: "fallback" },
    tilt: { t: "tilt", b: 1, g: 2 },
    shake: { t: "shake" },
    bye: { t: "bye" },
    full: { t: "full" },
  };

  it("relays phone input to the desk", () => {
    for (const k of ["ready", "fallback", "tilt", "shake"]) {
      expect(shouldRelay("phone", msgs[k])).toBe(true);
    }
  });
  it("drops relay-only messages from the phone", () => {
    for (const k of ["hello", "bye", "full"]) {
      expect(shouldRelay("phone", msgs[k])).toBe(false);
    }
  });
  it("never relays from the desk", () => {
    for (const m of Object.values(msgs)) expect(shouldRelay("desk", m)).toBe(false);
  });
});

describe("spend", () => {
  it("allows the phone's normal tilt rate indefinitely within the window", () => {
    const b = newBudget(0);
    // 30 messages a second for 10 seconds
    for (let i = 0; i < 300; i++) expect(spend(b, i * 33)).toBe(true);
  });

  it("closes a socket that floods within one window", () => {
    const b = newBudget(0);
    for (let i = 0; i < BUDGET_PER_WINDOW; i++) expect(spend(b, 1)).toBe(true);
    expect(spend(b, 2)).toBe(false);
  });

  it("starts a fresh window after the window passes", () => {
    const b = newBudget(0);
    for (let i = 0; i < BUDGET_PER_WINDOW; i++) spend(b, 1);
    expect(spend(b, BUDGET_WINDOW_MS + 1)).toBe(true);
  });

  it("caps the messages on one connection", () => {
    const b = newBudget(0);
    let ok = true;
    for (let i = 0; i < BUDGET_PER_SOCKET; i++) ok = spend(b, i * 33) && ok;
    expect(ok).toBe(true);
    expect(spend(b, BUDGET_PER_SOCKET * 33)).toBe(false);
  });
});

describe("deadlines", () => {
  it("arms the alarm for the earliest deadline", () => {
    expect(nextAlarm({})).toBeNull();
    expect(nextAlarm({ idle: 500 })).toBe(500);
    expect(nextAlarm({ grace: 100, idle: 500 })).toBe(100);
    expect(nextAlarm({ grace: 900, idle: 500 })).toBe(500);
  });

  it("reports which deadlines are due", () => {
    expect(dueDeadlines({ grace: 100, idle: 500 }, 99)).toEqual({ grace: false, idle: false });
    expect(dueDeadlines({ grace: 100, idle: 500 }, 100)).toEqual({ grace: true, idle: false });
    expect(dueDeadlines({ grace: 100, idle: 500 }, 600)).toEqual({ grace: true, idle: true });
    expect(dueDeadlines({ idle: 500 }, 600)).toEqual({ grace: false, idle: true });
  });
});
