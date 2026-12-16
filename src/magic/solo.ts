import { lines, shakeLine } from "./lines";
import { createShakeDetector } from "./motion";
import { reducedMotion, setupPage } from "./page";
import { prepareName, scatter } from "./stage";

type PermissionApi = { requestPermission?: () => Promise<string> };
const orientationApi = () => (typeof DeviceOrientationEvent === "undefined" ? undefined : (DeviceOrientationEvent as unknown as PermissionApi));
const motionApi = () => (typeof DeviceMotionEvent === "undefined" ? undefined : (DeviceMotionEvent as unknown as PermissionApi));

// The homepage on a phone: after the visible clock, "Shake your phone." and a real shake.
export function startSolo(lineEl: HTMLElement): void {
  const h1 = document.querySelector<HTMLElement>("h1");
  if (!h1) return;
  let letters: HTMLElement[] | null = null;
  let shakes = 0;
  let listening = false;

  const page = setupPage(lineEl, () => {
    page.setFinale(lines.shakePrompt);
    if (typeof motionApi()?.requestPermission === "function") makeTappable();
    else listen();
  });

  function listen(): void {
    if (listening) return;
    listening = true;
    const detect = createShakeDetector();
    window.addEventListener("devicemotion", (e) => {
      const a = e.acceleration;
      if (!a || a.x == null || a.y == null || a.z == null) return;
      if (!detect(Math.hypot(a.x, a.y, a.z), performance.now())) return;
      letters ??= prepareName(h1!);
      scatter(letters, reducedMotion());
      navigator.vibrate?.(60);
      page.setFinale(shakeLine(shakes++));
    });
  }

  function makeTappable(): void {
    lineEl.style.cursor = "pointer";
    lineEl.style.textDecoration = "underline";
    lineEl.setAttribute("role", "button");
    lineEl.tabIndex = 0;
    const onTap = async () => {
      lineEl.removeEventListener("click", onTap);
      lineEl.removeEventListener("keydown", onKey);
      lineEl.style.cursor = "";
      lineEl.style.textDecoration = "";
      lineEl.removeAttribute("role");
      lineEl.removeAttribute("tabindex");
      // On screen before the dialog covers it (no fade), still in the live region.
      page.setFinaleNow(lines.phoneMotionWarning);
      // Requested synchronously: iOS only honours it inside the tap's user gesture.
      try {
        const results = await Promise.all([
          orientationApi()?.requestPermission?.(),
          motionApi()?.requestPermission?.(),
        ]);
        if (results.every((r) => r === undefined || r === "granted")) {
          page.setFinale(lines.shakePrompt);
          listen();
        } else {
          page.setFinale("");
        }
      } catch {
        page.setFinale("");
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") void onTap();
    };
    lineEl.addEventListener("click", onTap);
    lineEl.addEventListener("keydown", onKey);
  }
}
