// All user-facing copy lives here. Edit freely.
export const lines = {
  qrPrompt: "Got a phone nearby?",
  hello: "Oh. Hello, phone.",
  noMotion: "No motion? I'll manage.",
  phoneLeft: "Phone left. It was nice while it lasted.",
  shakePrompt: "Shake your phone.",
  copied: "Copied. I'll pretend I didn't see.",
  back: "Oh. You're back.",
  resized: "Careful, it's fragile.",
  phoneIntro: "The page on your computer would like a word.",
  phoneConnect: "Connect",
  phoneMotionWarning:
    "Your phone is about to ask if this page can feel it move. It can't do the trick otherwise. Say yes.",
  phoneConnected: "Now look at your computer. Tilt this phone. Then shake it.",
  phoneFallback: "Fair. Drag your finger here instead.",
  phoneHome: "Back to primor.me",
  phoneEnded: "This trick has already ended. The magician has left.",
  phoneFull: "Someone else is already holding the other end.",
  phonePadLabel: "Drag to tilt. Double-tap to shake.",
  qrAlt: "QR code to connect your phone",
  consoleNote: "This page has a trick. It needs a phone, and a little patience.",
} as const;

// One line per shake. The last line is said standing still, and after it the
// page stops moving altogether.
export const shakeLines = [
  "Please stop.",
  "I had just got settled.",
  "Fine. Again.",
  "You're enjoying this.",
  "I'm getting dizzy.",
  "This is not what a portfolio is for.",
  "Last one. I mean it.",
  "That's it. I'm not moving.",
] as const;

/** The line for the nth shake (0-based), or null once the page has given up. */
export function shakeLine(count: number): string | null {
  return shakeLines[Math.max(0, count)] ?? null;
}

/**
 * How many parts of the page the nth shake (0-based) scatters, top down:
 * 1 name, 2 + role, 3 + sentence, 4 + contact list. Grows every two shakes.
 * 0 from "That's it. I'm not moving." on: nothing moves any more.
 */
export function shakeReach(count: number): number {
  const n = Math.max(0, count);
  if (n >= shakeLines.length - 1) return 0;
  return Math.min(4, Math.floor(n / 2) + 1);
}
