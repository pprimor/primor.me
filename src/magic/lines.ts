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

export function shakeLine(count: number): string {
  if (count <= 0) return "Please stop.";
  if (count === 1) return "I had just got settled.";
  if (count === 2) return "Fine. Again.";
  return "You're enjoying this.";
}
