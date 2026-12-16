export type Msg =
  | { t: "hello" } // relay → desk: phone opened /p
  | { t: "ready" } // phone → desk: motion granted, capture level
  | { t: "fallback" } // phone → desk: using drag pad
  | { t: "tilt"; b: number; g: number }
  | { t: "shake" }
  | { t: "bye" } // relay → other side: peer left for good
  | { t: "full" }; // relay → phone: room already has a phone

export const MAX_MSG_BYTES = 256;

const BARE_TYPES = ["hello", "ready", "fallback", "shake", "bye", "full"] as const;

function clamp180(n: number): number {
  return Math.max(-180, Math.min(180, n));
}

export function parseMsg(raw: unknown): Msg | null {
  if (typeof raw !== "string" || raw.length > MAX_MSG_BYTES) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const o = data as Record<string, unknown>;
  if (o.t === "tilt") {
    if (typeof o.b !== "number" || typeof o.g !== "number") return null;
    if (!Number.isFinite(o.b) || !Number.isFinite(o.g)) return null;
    return { t: "tilt", b: clamp180(o.b), g: clamp180(o.g) };
  }
  const bare = BARE_TYPES.find((t) => t === o.t);
  return bare ? ({ t: bare } as Msg) : null;
}

export function encodeMsg(m: Msg): string {
  return JSON.stringify(m);
}

export function newRoomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isRoomId(s: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(s);
}
