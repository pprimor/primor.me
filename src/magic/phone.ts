import { createShakeDetector } from "./motion";
import { encodeMsg, isRoomId, newRoomId, parseMsg, type Msg } from "./protocol";
import { lines } from "./lines";

const TILT_EVERY_MS = 33;
const SENSOR_WAIT_MS = 1200;
const RECONNECT_FOR_MS = 8000;
const RETRY_EVERY_MS = 500;
const DOUBLE_TAP_MS = 300;
const PAD_RANGE = 30;

type PermissionApi = { requestPermission?: () => Promise<string> };
const orientationApi: PermissionApi =
  typeof DeviceOrientationEvent === "undefined" ? {} : (DeviceOrientationEvent as unknown as PermissionApi);
const motionApi: PermissionApi =
  typeof DeviceMotionEvent === "undefined" ? {} : (DeviceMotionEvent as unknown as PermissionApi);
const needsPermission = typeof orientationApi.requestPermission === "function";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $("status");
const startEl = $("start");
const warningEl = $("warning");
const connectBtn = $<HTMLButtonElement>("connect");
const padEl = $("pad");
const homeEl = $("home");

$("intro").textContent = lines.phoneIntro;
connectBtn.textContent = lines.phoneConnect;
homeEl.querySelector("a")!.textContent = lines.phoneHome;

function showStatus(text: string): void {
  statusEl.textContent = text;
  statusEl.hidden = !text;
}

const room = new URLSearchParams(location.search).get("r") ?? "";
let ended = false;
let cleanups: (() => void)[] = [];

function end(text: string): void {
  ended = true;
  for (const c of cleanups) c();
  cleanups = [];
  startEl.hidden = true;
  padEl.hidden = true;
  showStatus(text);
  statusEl.classList.remove("muted");
  homeEl.hidden = false;
}

if (!isRoomId(room)) {
  end(lines.phoneEnded);
} else {
  start(room);
}

function start(roomId: string): void {
  const token = newRoomId(); // in memory only: nothing is stored
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const url = `${scheme}://${location.host}/api/room/${roomId}?role=phone&token=${token}`;

  let ws: WebSocket | null = null;
  let everOpened = false;
  let dropSince: number | null = null;
  // What the desk should know about this phone. Sent again on every open, so a tap
  // before the socket opens (or during a reconnect) is never lost.
  let mode: "ready" | "fallback" | null = null;

  const send = (m: Msg): void => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(encodeMsg(m));
  };

  function connect(): void {
    const socket = new WebSocket(url);
    ws = socket;
    socket.addEventListener("open", () => {
      everOpened = true;
      dropSince = null;
      if (mode) send({ t: mode });
    });
    socket.addEventListener("message", (e) => {
      const msg = parseMsg(e.data);
      if (msg?.t === "bye") end(lines.phoneEnded);
      else if (msg?.t === "full") end(lines.phoneFull);
    });
    socket.addEventListener("close", () => {
      if (ended || ws !== socket) return;
      if (!everOpened) return end(lines.phoneEnded);
      // Dropped mid-trick: keep the same token and retry quietly, without touching the screen.
      const now = performance.now();
      dropSince ??= now;
      if (now - dropSince > RECONNECT_FOR_MS) return end(lines.phoneEnded);
      setTimeout(() => {
        if (!ended) connect();
      }, RETRY_EVERY_MS);
    });
  }

  connect();
  const onHide = () => ws?.close();
  window.addEventListener("pagehide", onHide);
  cleanups.push(() => window.removeEventListener("pagehide", onHide));

  if (needsPermission) {
    warningEl.textContent = lines.phoneMotionWarning;
    warningEl.hidden = false;
  }

  connectBtn.addEventListener("click", () => {
    startEl.hidden = true;
    // Requested straight from the tap: iOS only honours it inside the user gesture.
    const asks = needsPermission
      ? [orientationApi.requestPermission?.(), motionApi.requestPermission?.()]
      : [];
    Promise.all(asks).then(
      (results) => {
        if (results.every((r) => r === "granted")) beginSensors();
        else beginPad();
      },
      () => beginPad(),
    );
  });

  // --- real sensors ----------------------------------------------------------------------

  function beginSensors(): void {
    let base: { b: number; g: number } | null = null;
    let lastSent = 0;
    let live = false;
    const detect = createShakeDetector();

    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      if (!live) {
        live = true;
        clearTimeout(waitTimer);
        mode = "ready";
        send({ t: "ready" });
        showStatus(lines.phoneConnected);
      }
      base ??= { b: e.beta, g: e.gamma };
      const now = performance.now();
      if (now - lastSent < TILT_EVERY_MS) return;
      lastSent = now;
      send({ t: "tilt", b: round(e.beta - base.b), g: round(e.gamma - base.g) });
    };
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.acceleration;
      if (!a || a.x == null || a.y == null || a.z == null) return;
      if (detect(Math.hypot(a.x, a.y, a.z), performance.now())) {
        send({ t: "shake" });
        navigator.vibrate?.(60);
      }
    };
    const stop = () => {
      window.removeEventListener("deviceorientation", onOrientation);
      window.removeEventListener("devicemotion", onMotion);
    };
    window.addEventListener("deviceorientation", onOrientation);
    window.addEventListener("devicemotion", onMotion);
    cleanups.push(stop);

    const waitTimer = window.setTimeout(() => {
      if (live || ended) return;
      stop();
      beginPad();
    }, SENSOR_WAIT_MS);
  }

  // --- the drag pad ----------------------------------------------------------------------

  function beginPad(): void {
    if (ended) return;
    mode = "fallback";
    send({ t: "fallback" });
    showStatus(lines.phoneFallback);
    padEl.textContent = lines.phonePadLabel;
    padEl.hidden = false;

    let lastSent = 0;
    let lastTap = 0;
    let dragging = false;
    const tilt = (e: PointerEvent, force = false) => {
      const now = performance.now();
      if (!force && now - lastSent < TILT_EVERY_MS) return;
      lastSent = now;
      const r = padEl.getBoundingClientRect();
      const clamp = (v: number) => Math.max(-PAD_RANGE, Math.min(PAD_RANGE, v));
      send({
        t: "tilt",
        b: round(clamp(((e.clientY - r.top) / r.height - 0.5) * 2 * PAD_RANGE)),
        g: round(clamp(((e.clientX - r.left) / r.width - 0.5) * 2 * PAD_RANGE)),
      });
    };
    padEl.addEventListener("pointerdown", (e) => {
      dragging = true;
      padEl.setPointerCapture(e.pointerId);
      const now = performance.now();
      if (now - lastTap < DOUBLE_TAP_MS) send({ t: "shake" });
      lastTap = now;
      tilt(e, true);
    });
    padEl.addEventListener("pointermove", (e) => {
      if (dragging) tilt(e);
    });
    const release = () => {
      if (!dragging) return;
      dragging = false;
      send({ t: "tilt", b: 0, g: 0 });
    };
    padEl.addEventListener("pointerup", release);
    padEl.addEventListener("pointercancel", release);
  }
}

function round(n: number): number {
  return Math.round(n * 10) / 10;
}
