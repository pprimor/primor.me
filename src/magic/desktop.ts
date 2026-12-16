import { newRoomId, parseMsg } from "./protocol";
import { createVisibleClock } from "./clock";
import { lines, shakeLine } from "./lines";
import { tiltToRotation } from "./motion";
import { createLine, prepareName, scatter, startTiltLoop } from "./stage";

const FINALE_AFTER_MS = 10_000;
const REACTION_MS = 4_000;
const SETTLE_MS = 1_500;
const EMAIL = "hello@primor.me";

const isComputer = matchMedia("(hover: hover) and (pointer: fine)").matches;
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

if (isComputer) {
  runComputer();
} else {
  // Phones: Task 6 adds the solo path here.
}

function runComputer(): void {
  const magic = document.getElementById("magic");
  const qrSlot = document.getElementById("magic-qr");
  const lineEl = document.getElementById("magic-line");
  const main = document.querySelector<HTMLElement>("main");
  const h1 = document.querySelector<HTMLElement>("h1");
  if (!magic || !qrSlot || !lineEl || !main || !h1) return;

  const line = createLine(lineEl);
  let persistent = ""; // the finale text a reaction must restore (qrPrompt / hello / phoneLeft / ...)
  let connected = false;
  let reactionTimer: number | undefined;
  let hideTimer: number | undefined;

  console.log("Psst. The page has a trick, and it needs a phone. Stay a little while.");

  // --- the slot: `#magic` is shown only while it has something to show -----------------

  function say(text: string): void {
    clearTimeout(hideTimer);
    if (text) magic!.hidden = false;
    line.say(text);
    if (!text) {
      hideTimer = window.setTimeout(() => {
        if (qrSlot!.hidden) magic!.hidden = true;
      }, 450);
    }
  }

  function setFinale(text: string): void {
    clearTimeout(reactionTimer);
    persistent = text;
    say(text);
  }

  // --- reactions: once each, never while a phone is connected --------------------------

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
  window.addEventListener("resize", () => react("resized", lines.resized));

  // --- visible clock -------------------------------------------------------------------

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
      openRoom();
    }
  }, 1000);

  // --- the room ------------------------------------------------------------------------

  let rotation = { x: 0, y: 0 };
  let stopTilt: (() => void) | null = null;
  let settleTimer: number | undefined;
  let letters: HTMLElement[] | null = null;
  let shakes = 0;
  let fallback = false;

  function openRoom(): void {
    const id = newRoomId();
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${scheme}://${location.host}/api/room/${id}?role=desk`);

    ws.addEventListener("open", async () => {
      try {
        const { renderSVG } = await import("uqr");
        if (ws.readyState !== WebSocket.OPEN) return;
        qrSlot!.innerHTML = renderSVG(`${location.origin}/p?r=${id}`, {
          blackColor: "currentColor",
          whiteColor: "transparent",
        });
        const svg = qrSlot!.querySelector("svg");
        svg?.setAttribute("width", "72");
        svg?.setAttribute("height", "72");
        svg?.setAttribute("aria-hidden", "true");
        qrSlot!.hidden = false;
        magic!.hidden = false;
        setFinale(lines.qrPrompt);
      } catch {
        ws.close();
      }
    });

    ws.addEventListener("message", (e) => {
      const msg = parseMsg(e.data);
      if (!msg) return;
      switch (msg.t) {
        case "hello":
          if (connected) return; // a phone briefly dropping and returning: silent
          connected = true;
          fallback = false;
          qrSlot!.hidden = true;
          setFinale(lines.hello);
          clearTimeout(settleTimer);
          stopTilt ??= startTiltLoop(main!, () => rotation);
          break;
        case "ready":
          if (fallback) {
            fallback = false;
            setFinale(lines.hello);
          }
          break;
        case "fallback":
          fallback = true;
          setFinale(lines.noMotion);
          break;
        case "tilt":
          rotation = tiltToRotation(msg.b, msg.g, reducedMotion());
          break;
        case "shake":
          letters ??= prepareName(h1!);
          scatter(letters, reducedMotion());
          setFinale(shakeLine(shakes++));
          break;
        case "bye":
          if (!connected) return;
          connected = false;
          rotation = { x: 0, y: 0 };
          // Let the page ease back to flat before the loop stops.
          settleTimer = window.setTimeout(() => {
            stopTilt?.();
            stopTilt = null;
          }, SETTLE_MS);
          qrSlot!.hidden = false;
          setFinale(lines.phoneLeft);
          break;
        default:
          break;
      }
    });

    ws.addEventListener("close", () => {
      // Never leave a QR code that can't work.
      connected = false;
      rotation = { x: 0, y: 0 };
      stopTilt?.();
      stopTilt = null;
      qrSlot!.hidden = true;
      qrSlot!.innerHTML = "";
      setFinale("");
    });

    window.addEventListener("pagehide", () => ws.close());
  }
}
