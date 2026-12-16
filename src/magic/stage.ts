import { smoothStep } from "./motion";

// DOM helpers shared by the computer page and (later) the phone solo path.

// Wraps each letter of the name in an aria-hidden span and gives the heading its
// original text as its accessible name. Returns the letter spans.
export function prepareName(h1: HTMLElement): HTMLElement[] {
  const text = h1.textContent ?? "";
  h1.setAttribute("aria-label", text);
  h1.textContent = "";
  return [...text].map((char) => {
    const span = document.createElement("span");
    span.setAttribute("aria-hidden", "true");
    span.textContent = char;
    span.style.display = "inline-block";
    span.style.whiteSpace = "pre";
    h1.appendChild(span);
    return span;
  });
}

const timers = new WeakMap<HTMLElement, number[]>();

function later(letter: HTMLElement, ms: number, fn: () => void): void {
  const id = window.setTimeout(fn, ms);
  const list = timers.get(letter) ?? [];
  list.push(id);
  timers.set(letter, list);
}

function cancel(letter: HTMLElement): void {
  for (const id of timers.get(letter) ?? []) clearTimeout(id);
  timers.set(letter, []);
  // Never leave a letter displaced or invisible: the caller re-applies from here.
  letter.style.transition = "none";
  letter.style.transform = "";
  letter.style.opacity = "";
}

const rand = (min: number, max: number) => min + Math.random() * (max - min);

// Letters fly off, then spring back with a short stagger. Reduced motion: fade out and in.
export function scatter(letters: HTMLElement[], reducedMotion: boolean): void {
  letters.forEach((letter, i) => {
    cancel(letter);
    if (reducedMotion) {
      letter.style.transition = "opacity .25s ease-out";
      letter.style.opacity = "0";
      later(letter, 450, () => {
        letter.style.transition = "opacity .4s ease-in";
        letter.style.opacity = "";
      });
      return;
    }
    letter.style.transition = "transform .25s ease-out";
    letter.style.transform = `translate(${rand(-80, 80)}px, ${rand(-40, 100)}px) rotate(${rand(-60, 60)}deg)`;
    later(letter, 450, () => {
      letter.style.transition = `transform .9s cubic-bezier(.2,1.4,.4,1) ${i * 30}ms`;
      letter.style.transform = "";
    });
  });
}

// A fixed slot for one muted line. Changing the text fades out, swaps, fades in.
// An empty string fades the line away. `sayNow` swaps without the fade.
export function createLine(el: HTMLElement): { say(text: string): void; sayNow(text: string): void } {
  let pending: number | undefined;
  return {
    sayNow(text: string): void {
      clearTimeout(pending);
      el.textContent = text;
      el.style.opacity = text ? "1" : "0";
    },
    say(text: string): void {
      clearTimeout(pending);
      el.style.opacity = "0";
      pending = window.setTimeout(() => {
        el.textContent = text;
        el.style.opacity = text ? "1" : "0";
      }, 400);
    },
  };
}

// Applies a smoothed 3D tilt to the target each frame. Returns a function that stops and resets it.
export function startTiltLoop(target: HTMLElement, getRotation: () => { x: number; y: number }): () => void {
  let x = 0;
  let y = 0;
  let frame = 0;
  const tick = () => {
    const want = getRotation();
    const nx = smoothStep(x, want.x);
    const ny = smoothStep(y, want.y);
    if (Math.abs(nx - x) > 0.001 || Math.abs(ny - y) > 0.001) {
      target.style.transform = `perspective(900px) rotateX(${nx}deg) rotateY(${ny}deg)`;
    }
    x = nx;
    y = ny;
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    target.style.transform = "";
  };
}

/** A small reluctant shiver, for shakes after the page has given up. */
export function wobble(letters: HTMLElement[], reducedMotion: boolean): void {
  if (reducedMotion) return;
  letters.forEach((letter) => {
    cancel(letter);
    letter.style.transition = "transform .12s ease-out";
    letter.style.transform = `rotate(${rand(-4, 4)}deg)`;
    later(letter, 140, () => {
      letter.style.transition = "transform .3s ease-in-out";
      letter.style.transform = "";
    });
  });
}
