import { newRoomId, parseMsg } from "./protocol";
import { lines, shakeLine } from "./lines";
import { tiltToRotation } from "./motion";
import { isComputer, reducedMotion, setupPage } from "./page";
import { startSolo } from "./solo";
import { prepareName, scatter, startTiltLoop } from "./stage";

const SETTLE_MS = 1_500;

const lineEl = document.getElementById("magic-line");
if (lineEl) {
  if (isComputer) runComputer(lineEl);
  else startSolo(lineEl);
}

function runComputer(lineEl: HTMLElement): void {
  const magic = document.getElementById("magic");
  const qrSlot = document.getElementById("magic-qr");
  const main = document.querySelector<HTMLElement>("main");
  const h1 = document.querySelector<HTMLElement>("h1");
  if (!magic || !qrSlot || !main || !h1) return;

  const page = setupPage(lineEl, openRoom);
  const { setFinale } = page;
  let connected = false;
  const setConnected = (on: boolean) => {
    connected = on;
    page.setConnected(on);
  };

  console.log(lines.consoleNote);
  qrSlot.setAttribute("aria-label", lines.qrAlt);

  // --- the room ------------------------------------------------------------------------

  let rotation = { x: 0, y: 0 };
  let stopTilt: (() => void) | null = null;
  let settleTimer: number | undefined;
  let letters: HTMLElement[] | null = null;
  let shakes = 0;
  let fallback = false;

  function showQr(on: boolean): void {
    qrSlot!.hidden = !on;
    magic!.classList.toggle("has-qr", on);
  }

  // Ease the page back to flat, then stop the loop.
  function settle(): void {
    rotation = { x: 0, y: 0 };
    clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      stopTilt?.();
      stopTilt = null;
    }, SETTLE_MS);
  }

  function openRoom(): void {
    const id = newRoomId();
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${scheme}://${location.host}/api/room/${id}?role=desk`);

    ws.addEventListener("open", async () => {
      try {
        const { renderSVG } = await import("uqr");
        if (ws.readyState !== WebSocket.OPEN) return;
        qrSlot!.innerHTML = renderSVG(`${location.origin}/p?r=${id}`, {
          blackColor: "#3a3a3a",
          whiteColor: "#fcfcfc",
          border: 2,
        });
        const svg = qrSlot!.querySelector("svg");
        svg?.setAttribute("width", "88");
        svg?.setAttribute("height", "88");
        svg?.setAttribute("aria-hidden", "true");
        showQr(true);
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
          setConnected(true);
          fallback = false;
          showQr(false);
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
          setConnected(false);
          settle();
          showQr(true);
          setFinale(lines.phoneLeft);
          break;
        default:
          break;
      }
    });

    ws.addEventListener("close", () => {
      // Never leave a QR code that can't work.
      setConnected(false);
      settle();
      showQr(false);
      qrSlot!.innerHTML = "";
      setFinale("");
    });

    window.addEventListener("pagehide", () => ws.close());
  }
}
