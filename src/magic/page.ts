import { createVisibleClock } from "./clock";
import { lines, shakeLine, shakeReach } from "./lines";
import { createLine, prepareName, prepareWords, scatter } from "./stage";

const FINALE_AFTER_MS = 10_000;
const REACTION_MS = 4_000;
const EMAIL = "hello@primor.me";

export const isComputer = matchMedia("(hover: hover) and (pointer: fine)").matches;
export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The page's shakeable parts, top down: name letters, role, sentence, contact.
 * Split lazily on the first shake, so the page is untouched until then.
 */
/** Returns false once the page has stopped moving for good. */
export function createShakeStage(): (count: number, say: (text: string) => void) => boolean {
  let groups: HTMLElement[][] | null = null;
  const prepare = (): HTMLElement[][] => {
    const name = document.querySelector<HTMLElement>("h1");
    const parts = ["header .role", "main section:nth-of-type(1)", "main section:nth-of-type(2)"]
      .map((selector) => document.querySelector<HTMLElement>(selector));
    return [
      name ? prepareName(name) : [],
      ...parts.map((el) => (el ? prepareWords(el) : [])),
    ];
  };
  return (count, say) => {
    groups ??= prepare();
    const reach = shakeReach(count);
    if (reach > 0) scatter(groups.slice(0, reach).flat(), reducedMotion());
    const line = shakeLine(count);
    if (line !== null) say(line);
    return reach > 0;
  };
}

export interface Page {
  say(text: string): void;
  setFinale(text: string): void;
  // Same, but on screen at once (no fade): for text that must be read before a dialog.
  setFinaleNow(text: string): void;
  setConnected(on: boolean): void;
}

// The wiring both paths share: the muted slot, once-each reactions, and the visible clock.
export function setupPage(lineEl: HTMLElement, onDue: () => void): Page {
  const line = createLine(lineEl);
  let persistent = ""; // the finale text a reaction must restore (qrPrompt / hello / phoneLeft / ...)
  let connected = false;
  let reactionTimer: number | undefined;

  // `#magic-line` stays rendered so its live region is always announced.
  function say(text: string): void {
    line.say(text);
  }

  function setFinale(text: string): void {
    clearTimeout(reactionTimer);
    persistent = text;
    say(text);
  }

  // Reactions: once each, never while a phone is connected.
  const fired = new Set<string>();
  function react(key: string, text: string): void {
    if (connected || fired.has(key)) return;
    fired.add(key);
    clearTimeout(reactionTimer);
    say(text);
    reactionTimer = window.setTimeout(() => say(persistent), REACTION_MS);
  }

  document.addEventListener("copy", () => {
    if (document.getSelection()?.toString().includes(EMAIL)) react("copied", lines.copied);
  });
  if (isComputer) window.addEventListener("resize", () => react("resized", lines.resized));

  const clock = createVisibleClock(FINALE_AFTER_MS);
  let wasHidden = false;
  if (document.visibilityState === "visible") clock.visible(performance.now());
  document.addEventListener("visibilitychange", () => {
    const now = performance.now();
    if (document.visibilityState === "visible") {
      clock.visible(now);
      if (wasHidden) react("back", lines.back);
    } else {
      wasHidden = true;
      clock.hidden(now);
    }
  });
  const poll = window.setInterval(() => {
    if (clock.isDue(performance.now())) {
      clearInterval(poll);
      onDue();
    }
  }, 1000);

  return {
    say,
    setFinale,
    setFinaleNow(text) {
      clearTimeout(reactionTimer);
      persistent = text;
      line.sayNow(text);
    },
    setConnected(on) {
      connected = on;
    },
  };
}
