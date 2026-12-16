const clamp = (v: number, limit: number) => Math.min(limit, Math.max(-limit, v));
const clean = (v: number) => (v === 0 ? 0 : v); // normalise -0

export function tiltToRotation(b: number, g: number, reducedMotion: boolean): { x: number; y: number } {
  const limit = reducedMotion ? 4 : 28;
  return { x: clean(clamp(-b * 0.5, limit)), y: clean(clamp(g * 0.7, limit)) };
}

export function smoothStep(current: number, target: number, factor = 0.15): number {
  return current + (target - current) * factor;
}

export function createShakeDetector(
  opts: { threshold?: number; cooldownMs?: number } = {},
): (magnitude: number, nowMs: number) => boolean {
  const threshold = opts.threshold ?? 18;
  const cooldownMs = opts.cooldownMs ?? 1200;
  let last = -Infinity;
  return (magnitude, nowMs) => {
    if (magnitude < threshold || nowMs - last < cooldownMs) return false;
    last = nowMs;
    return true;
  };
}
