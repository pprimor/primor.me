import { newRoomId, parseMsg } from "./protocol";
import { lines } from "./lines";
import { tiltToRotation } from "./motion";
import { createShakeStage, isComputer, reducedMotion, setupPage } from "./page";
import { startSolo } from "./solo";
import { startTiltLoop } from "./stage";

const SETTLE_MS = 1_500;
// Desk liveness: the room answers "ping" with "pong" without waking up.
const PING_EVERY_MS = 25_000;
const PONG_WITHIN_MS = 5_000;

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
  // Set once the page has said it is not moving: tilt is ignored until reload.
  let stopped = false;
  let stopTilt: (() => void) | null = null;
  let settleTimer: number | undefined;
  const shake = createShakeStage();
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
    let pingTimer: number | undefined;
    let pongTimer: number | undefined;
    let closed = false;

    // Never leave a QR code that can't work: hide everything quietly and drop the socket.
    function hideTrick(): void {
      if (closed) return;
      closed = true;
      clearInterval(pingTimer);
      clearTimeout(pongTimer);
      setConnected(false);
      settle();
      showQr(false);
      qrSlot!.innerHTML = "";
      setFinale("");
      ws.close();
    }

    ws.addEventListener("open", async () => {
      pingTimer = window.setInterval(() => {
        if (ws.readyState !== WebSocket.OPEN) return;
        ws.send("ping");
        clearTimeout(pongTimer);
        // A dead connection may never fire "close": no pong in time counts as gone.
        pongTimer = window.setTimeout(hideTrick, PONG_WITHIN_MS);
      }, PING_EVERY_MS);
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
        hideTrick();
      }
    });

    ws.addEventListener("message", (e) => {
      if (e.data === "pong") {
        clearTimeout(pongTimer);
        return;
      }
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
          if (fallback) return; // resent after a phone reconnect: already said
          fallback = true;
          setFinale(lines.noMotion);
          break;
        case "tilt":
          if (stopped) break;
          rotation = tiltToRotation(msg.b, msg.g, reducedMotion());
          break;
        case "shake":
          if (!shake(shakes++, setFinale)) {
            stopped = true;
            rotation = { x: 0, y: 0 };
          }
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

    ws.addEventListener("close", hideTrick);

    window.addEventListener("pagehide", () => ws.close());
  }
}
