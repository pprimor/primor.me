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
