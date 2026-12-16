// Counts only the time the page was visible; due once `limitMs` of it has passed.
export function createVisibleClock(limitMs: number) {
  let accumulated = 0;
  let since: number | null = null;
  return {
    visible(nowMs: number): void {
      if (since === null) since = nowMs;
    },
    hidden(nowMs: number): void {
      if (since === null) return;
      accumulated += nowMs - since;
      since = null;
    },
    isDue(nowMs: number): boolean {
      const total = accumulated + (since === null ? 0 : nowMs - since);
      return total >= limitMs;
    },
  };
}
