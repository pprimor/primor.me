# Phone Trick Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the "magician" act to primor.me: small deadpan reactions, a QR code that links a phone to the computer page (tilt and shake move the page), and a solo shake for phone visitors.

**Architecture:** The homepage stays static HTML; one deferred ES module (`src/magic/desktop.ts`) adds reactions and the trick. A separate Worker (`primor-me-rooms`) defines a `Room` Durable Object that relays messages between one computer socket and one phone socket; a Pages Function at `/api/room/:id` forwards WebSocket upgrades to it. All decision logic lives in pure, unit-tested modules; DOM and socket code is thin glue on top.

**Tech Stack:** Vite 6, TypeScript, Cloudflare Pages + Pages Functions, Cloudflare Workers + Durable Objects (WebSocket hibernation, SQLite-backed class), Vitest with `@cloudflare/vitest-pool-workers`, `uqr` for QR SVG.

**Spec:** `docs/superpowers/specs/2026-12-16-phone-trick-design.md`. Read it before starting any task; the copy and behaviour there are authoritative.

## Global Constraints

- Page content and contact links must be complete and usable with JavaScript off; no element rendered by JS may move existing content.
- Lighthouse thresholds in `lighthouserc.json` stay unchanged and must pass.
- No cookies, `localStorage`, `sessionStorage` or server-side storage of visitor data; no logging of message contents or IP addresses. (DO alarms are allowed; they hold no visitor data.)
- Computer vs phone: `matchMedia('(hover: hover) and (pointer: fine)').matches` is computer; anything else is phone (tablets count as phones). No user-agent sniffing.
- The finale line (QR on computer, "Shake your phone." on phone) appears only after **10 000 ms of the page being visible**.
- Tilt clamp **±28°**, reduced-motion clamp **±4°**; tilt mapping `x = -b * 0.5`, `y = g * 0.7`; smoothing factor **0.15** per frame.
- Shake: acceleration magnitude (without gravity) **> 18 m/s²**, cooldown **1200 ms**. Phone sends tilt at most every **33 ms**.
- Phone reconnect grace: **10 000 ms**.
- Room ids: 16 random bytes, base64url without padding (22 chars, regex `^[A-Za-z0-9_-]{22}$`).
- All user-facing copy comes from `src/magic/lines.ts`, verbatim from the spec. Never invent facts about Pedro.
- Each reaction fires at most once per visit; no reaction fires while a phone is connected.

## Review Focus

1. **Dead or missing room on `/p`** (old QR photo, desk tab closed, bad id): the phone shows the "trick has already ended" dead end with a link home, never a spinner. Tests: Task 2 (`no-desk`), Task 3 (bad id → 400), Task 6 manual check.
2. **A second phone scans while one is connected:** it is refused with a joke; the first phone keeps working. Tests: Task 2 (`full`), Task 6 manual check.
3. **Malformed or hostile messages to the relay** (non-JSON, unknown type, `NaN`/`Infinity`/huge numbers, oversized payloads): dropped, never relayed. Tests: Task 1.
4. **Tab hidden during the 10 seconds:** the clock pauses; the finale appears only after 10 s of visible time. Tests: Task 4.
5. **No JavaScript / crawlers / Lighthouse:** built HTML shows exactly today's content, no QR markup, no socket opened in the first 10 s. Check: Task 5 build + Lighthouse step.

---

### Task 1: Message protocol and room ids

**Files:**
- Create: `src/magic/protocol.ts`, `src/magic/protocol.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Msg =
    | { t: "hello" }            // relay → desk: phone opened /p
    | { t: "ready" }            // phone → desk: motion granted, capture level
    | { t: "fallback" }         // phone → desk: using drag pad
    | { t: "tilt"; b: number; g: number }
    | { t: "shake" }
    | { t: "bye" }              // relay → other side: peer left for good
    | { t: "full" };            // relay → phone: room already has a phone
  export function parseMsg(raw: unknown): Msg | null;
  export function encodeMsg(m: Msg): string;
  export function newRoomId(): string;
  export function isRoomId(s: string): boolean;
  export const MAX_MSG_BYTES = 256;
  ```

- [ ] **Step 1: Write the failing tests** in `protocol.test.ts`:
  - `parseMsg('{"t":"shake"}')` → `{ t: "shake" }`; same for each type.
  - `parseMsg('{"t":"tilt","b":12.5,"g":-3}')` → `{ t: "tilt", b: 12.5, g: -3 }`.
  - Tilt numbers are clamped to ±180: `b: 9999` → `b: 180`.
  - Returns `null` for: `"not json"`, `'{"t":"explode"}'`, `'{"t":"tilt","b":"1","g":2}'`, a tilt where `b` is `NaN` via `'{"t":"tilt","b":null,"g":1}'`, any non-string input (`ArrayBuffer`), and any string longer than `MAX_MSG_BYTES`.
  - Extra fields are stripped: `parseMsg('{"t":"shake","x":1}')` → `{ t: "shake" }` exactly.
  - `encodeMsg` round-trips through `parseMsg` for every type.
  - `newRoomId()` matches `/^[A-Za-z0-9_-]{22}$/`; 1000 calls produce 1000 distinct ids.
  - `isRoomId` accepts a `newRoomId()` value; rejects `""`, `"abc"`, a 22-char string containing `/`, and a 23-char id.

- [ ] **Step 2: Run** `npx vitest run src/magic/protocol.test.ts` — expected FAIL (module not found).

- [ ] **Step 3: Implement** in `src/magic/protocol.ts`. `newRoomId` uses `crypto.getRandomValues(new Uint8Array(16))` then base64url without padding (works in browser and Workers).

- [ ] **Step 4: Run** `npx vitest run src/magic/protocol.test.ts` — expected PASS.

- [ ] **Step 5: Commit** `feat(magic): message protocol and room ids`

---

### Task 2: Room decisions (pure)

**Files:**
- Create: `src/magic/room-logic.ts`, `src/magic/room-logic.test.ts`

**Interfaces:**
- Consumes: `Msg` from Task 1.
- Produces:
  ```ts
  export type Role = "desk" | "phone";
  export type Attachment = { role: Role; token: string };
  export type JoinDecision =
    | { kind: "accept"; notifyDesk: Msg | null; cancelGrace: boolean }
    | { kind: "replace"; notifyDesk: null; cancelGrace: true } // same phone token rejoining; close the stale socket
    | { kind: "refuse"; reason: "full" | "no-desk" | "desk-taken" };
  export function decideJoin(present: Attachment[], incoming: Attachment): JoinDecision;
  export type LeaveDecision =
    | { kind: "phone-grace"; graceMs: number } // start the 10 s alarm
    | { kind: "desk-gone"; notifyPhone: Msg }   // { t: "bye" }
    | { kind: "nothing" };
  export function decideLeave(remaining: Attachment[], leaving: Attachment): LeaveDecision;
  export function decideGraceExpired(present: Attachment[]): Msg | null; // { t: "bye" } for the desk if no phone came back
  export function shouldRelay(from: Role, m: Msg): boolean;
  export const PHONE_GRACE_MS = 10_000;
  ```

- [ ] **Step 1: Write the failing tests** in `room-logic.test.ts`:
  - Desk joins empty room → `accept`, `notifyDesk: null`.
  - Second desk joins → `refuse`, `desk-taken`.
  - Phone joins with no desk → `refuse`, `no-desk`.
  - Phone joins with desk present → `accept`, `notifyDesk: { t: "hello" }`, `cancelGrace: true`.
  - Phone with token `A` present, phone with token `B` joins → `refuse`, `full`.
  - Phone with token `A` present (stale socket), phone with token `A` joins → `replace`.
  - Phone leaves while desk remains → `phone-grace` with `graceMs: 10000`.
  - Desk leaves while phone remains → `desk-gone`, `notifyPhone: { t: "bye" }`.
  - Last socket leaves → `nothing`.
  - `decideGraceExpired` with only a desk present → `{ t: "bye" }`; with a phone present → `null`; with nobody → `null`.
  - `shouldRelay("phone", m)` is true for `ready`, `fallback`, `tilt`, `shake`; false for `hello`, `bye`, `full`. `shouldRelay("desk", anything)` is false (the desk never sends to the phone).

- [ ] **Step 2: Run** `npx vitest run src/magic/room-logic.test.ts` — expected FAIL.
- [ ] **Step 3: Implement** in `src/magic/room-logic.ts`.
- [ ] **Step 4: Run** the same command — expected PASS.
- [ ] **Step 5: Commit** `feat(magic): room join and leave decisions`

---

### Task 3: Rooms Worker, Pages Function, config and deploy

**Files:**
- Create: `workers/rooms/src/index.ts`, `workers/rooms/wrangler.toml`
- Create: `functions/api/room/[id].ts`, `functions/lib/room/handler.ts`, `functions/lib/room/handler.test.ts`
- Modify: `wrangler.toml` (Pages), `vitest-env.d.ts`, `tsconfig.json` (include `workers/**/*`), `package.json` (scripts), `.github/workflows/vite.yml`, `README.md`

**Interfaces:**
- Consumes: Task 1 `parseMsg`, `encodeMsg`, `isRoomId`; Task 2 everything.
- Produces:
  - WebSocket endpoint `GET /api/room/:id?role=desk` and `GET /api/room/:id?role=phone&token=<string ≤ 64 chars, [A-Za-z0-9_-]>`.
  - `export async function handleRoomRequest(request: Request, env: { ROOMS: DurableObjectNamespace }, id: string): Promise<Response>` in `functions/lib/room/handler.ts`.
  - Durable Object class `Room` exported from `workers/rooms/src/index.ts`, Worker name `primor-me-rooms`.

- [ ] **Step 1: Write the failing tests** in `functions/lib/room/handler.test.ts`, using a fake `ROOMS` whose `get().fetch` records the request and returns `new Response(null, { status: 200 })` (status 101 can't be constructed in tests):
  - Bad id (`"abc"`) → 400, `ROOMS` not called.
  - Missing `Upgrade: websocket` header → 426.
  - `role` other than `desk`/`phone` → 400.
  - `role=phone` without a valid `token` → 400.
  - Valid desk request → forwarded; `ROOMS.idFromName` called with the id.

- [ ] **Step 2: Run** `npx vitest run functions/lib/room` — expected FAIL.

- [ ] **Step 3: Implement** `handleRoomRequest` and `functions/api/room/[id].ts` (`onRequestGet` calls it with `context.params.id`).

- [ ] **Step 4: Run** `npx vitest run functions/lib/room` — expected PASS.

- [ ] **Step 5: Implement the `Room` Durable Object** in `workers/rooms/src/index.ts` (`extends DurableObject`), using the hibernation API:
  - `fetch`: build `Attachment` from the query, call `decideJoin` with `this.ctx.getWebSockets().map(ws => ws.deserializeAttachment())`. On `refuse`, accept the socket, send `encodeMsg({ t: "full" })` for `full` / `{ t: "bye" }` for `no-desk`, then close it (so the phone page can show the joke). On `replace`, close the stale phone socket first. On `accept`/`replace`, `this.ctx.acceptWebSocket(server)`, `server.serializeAttachment(att)`, send `notifyDesk` to the desk, and `this.ctx.storage.deleteAlarm()` when `cancelGrace`.
  - `webSocketMessage`: `parseMsg`; if `shouldRelay(sender.role, m)`, send `encodeMsg(m)` to the desk.
  - `webSocketClose` / `webSocketError`: `decideLeave`; `phone-grace` → `setAlarm(Date.now() + graceMs)`; `desk-gone` → send `bye` to the phone and close it.
  - `alarm`: `decideGraceExpired`; send the result to the desk if non-null.
  - Default export `fetch` returns 404 (the Worker is only reached through the binding).
  - No `console.log` of message contents.

- [ ] **Step 6: Config.**
  - `workers/rooms/wrangler.toml`: `name = "primor-me-rooms"`, `main = "src/index.ts"`, same `compatibility_date` as the Pages project, a `[[durable_objects.bindings]]` (`name = "ROOMS"`, `class_name = "Room"`) and `[[migrations]] tag = "v1"`, `new_sqlite_classes = ["Room"]`.
  - Pages `wrangler.toml`: add `[[durable_objects.bindings]] name = "ROOMS"`, `class_name = "Room"`, `script_name = "primor-me-rooms"`.
  - `vitest-env.d.ts`: add `ROOMS: DurableObjectNamespace`.
  - `package.json`: `"dev:rooms": "wrangler dev --config workers/rooms/wrangler.toml"`.
  - `.github/workflows/vite.yml` deploy job: a step `npx wrangler deploy --config workers/rooms/wrangler.toml` (same env as the Pages step) **before** `wrangler pages deploy`.
  - `README.md`: one short section on the rooms Worker, `npm run dev:rooms` alongside `dev:full`, and that the API token needs Workers Scripts edit permission.

- [ ] **Step 7: Run the whole suite** `npm run lint && npm run typecheck && npm test` — expected all PASS, including the existing contact tests. If Miniflare refuses to start because `primor-me-rooms` isn't available, override the `ROOMS` binding in `vitest.config.ts` `miniflare` options rather than removing it from `wrangler.toml`.

- [ ] **Step 8: Local relay check.** Run `npm run dev:rooms` and `npm run dev:full` (plus `npm run dev`). With a small Node script using `ws`, connect a desk to `ws://localhost:8788/api/room/<newRoomId()>?role=desk`, then a phone with a token. Expected: desk receives `{"t":"hello"}`; phone `shake` reaches the desk; a second phone with another token receives `{"t":"full"}` and is closed; closing the phone produces `{"t":"bye"}` at the desk after about 10 s, and not if the same token reconnects within that time.

- [ ] **Step 9: Commit** `feat(rooms): Durable Object relay and /api/room function`

---

### Task 4: Motion and timing helpers, copy

**Files:**
- Create: `src/magic/motion.ts`, `src/magic/motion.test.ts`, `src/magic/clock.ts`, `src/magic/clock.test.ts`, `src/magic/lines.ts`, `src/magic/lines.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // motion.ts
  export function tiltToRotation(b: number, g: number, reducedMotion: boolean): { x: number; y: number };
  export function smoothStep(current: number, target: number, factor?: number): number; // default 0.15
  export function createShakeDetector(opts?: { threshold?: number; cooldownMs?: number }): (magnitude: number, nowMs: number) => boolean; // defaults 18, 1200
  // clock.ts
  export function createVisibleClock(limitMs: number): {
    visible(nowMs: number): void; hidden(nowMs: number): void; isDue(nowMs: number): boolean;
  };
  // lines.ts — exact copy from the spec
  export const lines: {
    qrPrompt: "Got a phone nearby?"; hello: "Oh. Hello, phone."; noMotion: "No motion? I'll manage.";
    phoneLeft: "Phone left. It was nice while it lasted."; shakePrompt: "Shake your phone.";
    copied: "Copied. I'll pretend I didn't see."; back: "Oh. You're back."; resized: "Careful, it's fragile.";
    phoneIntro: "The page on your computer would like a word."; phoneConnect: "Connect";
    phoneMotionWarning: "Your phone is about to ask if this page can feel it move. It can't do the trick otherwise. Say yes.";
    phoneConnected: "Now look at your computer. Tilt this phone. Then shake it.";
    phoneFallback: "Fair. Drag your finger here instead.";
    phoneEnded: "This trick has already ended. The magician has left.";
    phoneFull: string; // drafted by the implementer in the same voice, e.g. "Someone else is already holding the other end."
  };
  export function shakeLine(count: number): string; // 0 → "Please stop.", 1 → "I had just got settled.", 2 → "Fine. Again.", ≥3 → "You're enjoying this."
  ```
  Use straight apostrophes in the source; `lines.ts` is the single place Pedro edits copy.

- [ ] **Step 1: Write the failing tests:**
  - `tiltToRotation(10, 10, false)` → `{ x: -5, y: 7 }`; `(100, -100, false)` → `{ x: -28, y: -28 }`; `(100, 100, true)` → `{ x: -4, y: 4 }`.
  - `smoothStep(0, 10)` → `1.5`.
  - Shake detector: `(19, 0)` → true; `(19, 500)` → false (cooldown); `(19, 1300)` → true; `(17, 5000)` → false.
  - Visible clock (10 000): `visible(0); isDue(9999)` → false; `isDue(10000)` → true. `visible(0); hidden(4000); visible(60000); isDue(65999)` → false; `isDue(66000)` → true. `hidden` before any `visible` is harmless.
  - `shakeLine(0..5)` matches the sequence above.

- [ ] **Step 2: Run** `npx vitest run src/magic` — expected FAIL for the new files.
- [ ] **Step 3: Implement** the three modules.
- [ ] **Step 4: Run** `npx vitest run src/magic` — expected PASS.
- [ ] **Step 5: Commit** `feat(magic): tilt, shake, visible clock and copy`

---

### Task 5: The computer page

**Files:**
- Create: `src/magic/desktop.ts`, `src/magic/stage.ts`
- Modify: `index.html`, `package.json` (add `uqr`)

**Interfaces:**
- Consumes: Tasks 1, 4. Endpoint from Task 3.
- Produces (`stage.ts`, shared with Task 6):
  ```ts
  export function prepareName(h1: HTMLElement): HTMLElement[]; // wraps letters in aria-hidden spans, sets aria-label to the original text, returns the spans
  export function scatter(letters: HTMLElement[], reducedMotion: boolean): void; // fly off then spring back with stagger; reduced motion: fade out/in
  export function createLine(el: HTMLElement): { say(text: string): void }; // fade-swap text in the fixed slot
  export function startTiltLoop(target: HTMLElement, getRotation: () => { x: number; y: number }): () => void; // rAF loop applying perspective(900px) rotateX/rotateY with smoothStep; returns stop
  ```

- [ ] **Step 1: `index.html`.** Add, after `</main>`, an empty `<div id="magic" hidden>` holding a QR slot and `<p id="magic-line" aria-live="polite">`, styled muted with `margin-top: 4rem` (it is the last element, so it shifts nothing). Add `<script type="module" src="/src/magic/desktop.ts"></script>` at the end of `<body>`. Add the View Source HTML comment near the top of `<body>`, addressed to the reader: it confesses how the trick works (one room, two sockets, nothing kept) in the deadpan voice. Add `transform-origin: 50% 40%` for `main`. Leave the visible content unchanged.

- [ ] **Step 2: `stage.ts`** with the four functions above, matching the spike's timings (`/private/tmp/claude-501/s/488167181206/scratchpad/qr-spike/desktop.html`): scatter offsets up to ±80px x, −40..100px y, ±60°, spring back `.9s cubic-bezier(.2,1.4,.4,1)` with 30 ms stagger after 450 ms.

- [ ] **Step 3: `desktop.ts`.** Exports nothing; runs on load:
  - `isComputer` via the Global Constraints media query. Phones go to the solo path (Task 6 adds it; for now return early on phones).
  - Reactions, each once per visit, suppressed while a phone is connected, written to `#magic-line` (also used by the finale) and auto-clearing after 4 s: `copy` event whose selection includes `hello@primor.me` → `lines.copied`; `visibilitychange` back to visible after being hidden → `lines.back`; `resize` → `lines.resized`. One `console.log` on load: a short deadpan note pointing at the phone trick.
  - Visible clock (10 000 ms) driven by `visibilitychange`, checked every second. When due: `newRoomId()`, open `wss://<host>/api/room/<id>?role=desk`, and on open dynamically `import('uqr')` and render `renderSVG(`${origin}/p?r=${id}`)` in muted grey into the QR slot (~72px, alt "QR code to connect your phone"), unhide `#magic`, say `lines.qrPrompt`.
  - Messages: `hello` → hide QR, say `lines.hello`, mark connected; `ready` → reset level; `fallback` → say `lines.noMotion`; `tilt` → target = `tiltToRotation(b, g, reducedMotion)`; `shake` → `scatter` + `shakeLine(n++)`; `bye` → target back to 0, show QR, say `lines.phoneLeft`, mark disconnected.
  - If the socket closes unexpectedly, hide `#magic` silently (never show a QR that can't work).

- [ ] **Step 4: Build and audit.** `npm run build`, then check `dist/index.html`: content identical to before, `#magic` present but `hidden`, no inline QR. `npm run lighthouse` — expected all assertions pass.

- [ ] **Step 5: Browser check.** With `dev:rooms` + `dev:full` running, open `http://localhost:8788/` in Playwright at 1280×720: after ~10 s the QR and "Got a phone nearby?" appear; copying the email shows the copied line; with the Node phone script from Task 3 (reading the room id from the QR's URL), `hello` swaps the line, `tilt` rotates `main`, `shake` scatters the name, closing yields "Phone left..." after ~10 s. Repeat with `prefers-reduced-motion: reduce`: rotation stays within ±4°.

- [ ] **Step 6: Commit** `feat(magic): reactions and the QR trick on the computer page`

---

### Task 6: The phone side

**Files:**
- Create: `p.html`, `src/magic/phone.ts`, `src/magic/solo.ts`
- Modify: `vite.config.ts` (add `p.html` as a build input and give it `noindex` + a title via the site-meta plugin), `src/magic/desktop.ts` (call solo on phones)

**Interfaces:**
- Consumes: Tasks 1, 4, 5 (`stage.ts`).
- Produces: page at `/p?r=<roomId>`; `export function startSolo(): void` in `solo.ts`.

- [ ] **Step 1: `p.html`** styled like the homepage (same CSS variables, centred column), with the intro line and Connect button from `lines`, a hidden status line, and a hidden drag pad. Module script `/src/magic/phone.ts`.

- [ ] **Step 2: `phone.ts`.**
  - Read `r`; if `!isRoomId(r)` → show `lines.phoneEnded` with a link to `/` and stop.
  - Generate an in-memory token (`newRoomId()`), connect immediately on load as `role=phone` so the computer says hello at the scan. On `{ t: "bye" }` or close before connecting → `lines.phoneEnded` + link home. On `{ t: "full" }` → `lines.phoneFull` + link home.
  - If the socket drops later, reconnect with the same token (up to ~8 s of retries) without changing the screen.
  - On iPhone (`typeof DeviceOrientationEvent.requestPermission === "function"`), show `lines.phoneMotionWarning` above the button. Connect tap: request orientation and motion permission, then send `ready`, show `lines.phoneConnected`, stream `tilt` (relative to the first reading, at most every 33 ms) and `shake` via `createShakeDetector` on `devicemotion` `acceleration` magnitude, with `navigator.vibrate?.(60)`.
  - Refused permission or no orientation event within 1200 ms → send `fallback`, show `lines.phoneFallback` and the drag pad: drag maps pad position to `b, g` in ±30, release sends `tilt 0 0`, double-tap (< 300 ms) sends `shake`.

- [ ] **Step 3: `solo.ts` + hook in `desktop.ts`.** On phones, after the 10 s visible clock: show `lines.shakePrompt` in `#magic-line`. If iPhone permission is needed, the line is a button: on tap show `lines.phoneMotionWarning`, request permission, then listen. Otherwise listen straight away. Each detected shake → `scatter` + `shakeLine(n++)`. The tab-return reaction still applies; resize does not fire on phones.

- [ ] **Step 4: Build and check.** `npm run build`; `dist/p.html` exists and has `noindex`; `npm run lint && npm run typecheck && npm test` — all PASS. In Playwright: `/p?r=bad` shows the ended message; `/p?r=<live room>` makes the desk say hello before any tap; a second `/p` tab on the same room shows `phoneFull` while the first keeps relaying; at 375×700 with touch emulation the homepage shows "Shake your phone." after ~10 s and no QR.

- [ ] **Step 5: Commit** `feat(magic): phone page and solo shake`

---

### Task 7: Pre-merge check on real devices

**Files:** none (unless fixes are needed).

- [ ] **Step 1: Deploy the rooms Worker once** — this is an outward action; ask Pedro before running `npx wrangler deploy --config workers/rooms/wrangler.toml`, so the PR's Pages preview can bind to it.
- [ ] **Step 2: Push the branch and open the PR** (ask Pedro first). Wait for CI and the Cloudflare preview.
- [ ] **Step 3: On the preview URL**, Pedro checks with his own Mac and iPhone: QR after 10 s, hello at scan, motion dialog announced, tilt and shake feel right, refusing motion gives the drag pad, locking the phone for 5 s doesn't end the trick, closing `/p` ends it after ~10 s, phone-only visit shows "Shake your phone.". Tune shake threshold or smoothing only if something feels off, with a commit per change.
- [ ] **Step 4:** Stop here; merging is Pedro's call.
