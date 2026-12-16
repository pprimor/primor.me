import type { Msg } from "./protocol";

export type Role = "desk" | "phone";
export type Attachment = { role: Role; token: string };

export const PHONE_GRACE_MS = 10_000;

export type JoinDecision =
  | { kind: "accept"; notifyDesk: Msg | null; cancelGrace: boolean }
  | { kind: "replace"; notifyDesk: null; cancelGrace: true } // same phone token rejoining; close the stale socket
  | { kind: "refuse"; reason: "full" | "no-desk" | "desk-taken" };

export function decideJoin(present: Attachment[], incoming: Attachment): JoinDecision {
  const hasDesk = present.some((a) => a.role === "desk");
  if (incoming.role === "desk") {
    if (hasDesk) return { kind: "refuse", reason: "desk-taken" };
    return { kind: "accept", notifyDesk: null, cancelGrace: false };
  }
  if (!hasDesk) return { kind: "refuse", reason: "no-desk" };
  const phone = present.find((a) => a.role === "phone");
  if (!phone) return { kind: "accept", notifyDesk: { t: "hello" }, cancelGrace: true };
  if (phone.token === incoming.token) {
    return { kind: "replace", notifyDesk: null, cancelGrace: true };
  }
  return { kind: "refuse", reason: "full" };
}

export type LeaveDecision =
  | { kind: "phone-grace"; graceMs: number } // start the 10 s alarm
  | { kind: "desk-gone"; notifyPhone: Msg } // { t: "bye" }
  | { kind: "nothing" };

export function decideLeave(remaining: Attachment[], leaving: Attachment): LeaveDecision {
  if (leaving.role === "phone" && remaining.some((a) => a.role === "desk")) {
    return { kind: "phone-grace", graceMs: PHONE_GRACE_MS };
  }
  if (leaving.role === "desk" && remaining.some((a) => a.role === "phone")) {
    return { kind: "desk-gone", notifyPhone: { t: "bye" } };
  }
  return { kind: "nothing" };
}

// A bye for the desk if no phone came back within the grace period.
export function decideGraceExpired(present: Attachment[]): Msg | null {
  const hasDesk = present.some((a) => a.role === "desk");
  const hasPhone = present.some((a) => a.role === "phone");
  return hasDesk && !hasPhone ? { t: "bye" } : null;
}

const PHONE_TO_DESK: Msg["t"][] = ["ready", "fallback", "tilt", "shake"];

export function shouldRelay(from: Role, m: Msg): boolean {
  return from === "phone" && PHONE_TO_DESK.includes(m.t);
}

// --- bounds ---------------------------------------------------------------------------

// A room with no phone in it closes after this long (no phone ever came, or it left for good).
export const ROOM_IDLE_MS = 20 * 60_000;

// The phone sends tilt about every 33 ms (~30/s). Twice that, sustained over the window,
// or this many messages on one connection, and the socket is closed.
export const BUDGET_WINDOW_MS = 5_000;
export const BUDGET_PER_WINDOW = 300; // 60 messages/s sustained
export const BUDGET_PER_SOCKET = 20_000;

export type Budget = { windowStart: number; inWindow: number; total: number };

export function newBudget(now: number): Budget {
  return { windowStart: now, inWindow: 0, total: 0 };
}

// Counts one message. Returns false once the socket is over budget.
export function spend(b: Budget, now: number): boolean {
  if (now - b.windowStart >= BUDGET_WINDOW_MS) {
    b.windowStart = now;
    b.inWindow = 0;
  }
  b.inWindow++;
  b.total++;
  return b.inWindow <= BUDGET_PER_WINDOW && b.total <= BUDGET_PER_SOCKET;
}

// The room's one alarm serves two deadlines: the phone's grace and the room's idle limit.
export type Deadlines = { grace?: number; idle?: number };

export function nextAlarm(d: Deadlines): number | null {
  const times = [d.grace, d.idle].filter((t): t is number => typeof t === "number");
  return times.length ? Math.min(...times) : null;
}

export function dueDeadlines(d: Deadlines, now: number): { grace: boolean; idle: boolean } {
  return {
    grace: d.grace !== undefined && d.grace <= now,
    idle: d.idle !== undefined && d.idle <= now,
  };
}
