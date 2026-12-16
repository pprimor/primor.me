# The phone trick: design

Date: 2026-12-16 · Status: approved by Pedro, 2026-12-16

## Intent

primor.me was just stripped to one quiet page (PR #21): name, role, one
sentence, four contact links, no JavaScript. Pedro wants visitors to be
**surprised the way a magician surprises an audience, with humour**. The
page looks ordinary, which is the misdirection. Then it does something it
shouldn't be able to do, and it is funny about it.

The act has three parts:

1. **Setup.** The quiet page, unchanged.
2. **Build-up.** Small deadpan reactions to what the visitor just did. The
   page reacts; it never recites the visitor's actions back to them.
3. **Finale, on a computer.** A small grey QR code. The visitor scans it with
   their phone, and the computer page reacts at that instant ("Oh. Hello,
   phone."). Tilting the phone tilts the page in 3D; shaking the phone
   scatters the letters of Pedro's name, which spring back while the page
   complains.
4. **Finale, on a phone.** No QR code (it would point at the phone they're
   holding). A grey line, "Shake your phone.", and the same shake joke on
   one screen.

A throwaway spike (Node relay on the LAN, self-signed HTTPS) proved the
finale lands: Pedro tried it and liked it.

## Goals

- The trick feels like magic: the computer reacts the instant the phone
  connects, and tilt follows the phone with no visible lag.
- The humour is dry and polite: short grey lines in the page's own voice.
- Clients are never in the way of anything: the page looks and reads
  exactly as it does today until the visitor does something.
- Works on iPhone Safari, Android Chrome, and desktop Chrome, Safari,
  Firefox, Edge.

## Non-goals (v1)

- The sealed prediction (replaced by the phone trick).
- Change blindness, the mentalist email, the printout trick, ghost cursors:
  ideas discussed, not in this version.
- The X11 desktop: Pedro does not want it back.
- Greeting by city or local time. Pedro said that would be acceptable, but
  he was uneasy about the page describing visitors, so it stays out of v1.
  *(My call.)*
- Pairing the other way round (phone shows a code to open on a computer).

## Anti-goals: failure even if it works

- **It looks broken.** Any effect a visitor could mistake for a bug (layout
  jumping, text left scattered, an error) is a failure.
- **It feels like surveillance.** Nothing says what the visitor did, where
  they are, or how long they stayed.
- **It costs clients anything.** Content, contact links and CV must be
  readable and usable with JavaScript off, and the first paint must stay as
  fast as today.
- **It announces itself.** No "click for magic" button, no banner.

## Constraints

- Hosting stays Cloudflare Pages (project `primor-me`), deployed by the
  existing GitHub Actions workflow (`.github/workflows/vite.yml`). Lint,
  typecheck, tests, build and Lighthouse must stay green. Lighthouse
  thresholds stay as they are in `lighthouserc.json`.
- The page stays plain HTML and CSS built by Vite. Any JavaScript is small,
  loads after first paint, and the page is complete without it.
- iPhone Safari only exposes tilt and shake after a permission dialog that
  must be triggered by a tap. No site can avoid it.
- Motion sensors need HTTPS (fine in production).
- Nothing is stored about visitors. Rooms exist only while in use. The
  existing Cloudflare Web Analytics beacon stays unchanged.
- Never invent facts about Pedro in copy. All copy below is a draft for
  Pedro to edit.

## Approaches considered

How the two screens talk:

1. **Cloudflare Durable Object relay (chosen).** One small Worker defines a
   `Room` Durable Object; each visit gets a room that relays messages
   between one computer and one phone over WebSockets. It is on the
   Cloudflare account the site already uses, fits the free plan at this
   traffic, and runs near the visitor, so latency is low.
2. **Third-party real-time service (Ably, Pusher).** Quick to wire, but adds
   an account, a vendor that sees visitor connections, and possible cost.
   It goes against the stripped-down direction.
3. **WebRTC peer-to-peer.** Still needs a relay to pair the devices, so it is
   option 1 plus NAT traversal problems on office and mobile networks.

What phone visitors get:

1. **Solo shake (chosen).** Same shake joke on one screen. Cheap, since the
   code is shared.
2. **Reverse pairing.** Phone shows a code to open on a computer. Clever,
   rarely used.
3. **Nothing.** Leaves most visitors (likely mobile, from LinkedIn) without
   a finale.

## Decided

### Detecting computer vs phone

Use capability, not user agent: `matchMedia('(hover: hover) and (pointer:
fine)')` means computer and shows the QR line; otherwise phone and shows the
shake line. Tablets count as phones.

### The computer side

- Below the contact list, after a gap, one muted line with a small QR code
  (about 72px, grey on transparent): **"Got a phone nearby?"**
- The line fades in only after the visitor has stayed about 10 seconds with
  the page visible, and only once JavaScript has loaded and a room has been
  opened, so it never shows a QR code that can't work. Visitors who leave
  sooner never see it, and the room is opened only for those who stay.
  *(Pedro approved my recommendation: it shouldn't be visible at first
  glance.)*
- The moment `/p` opens on the phone (before any tap), the QR fades out and
  the line becomes **"Oh. Hello, phone."** The surprise happens at the scan.
  Once the phone taps Connect and motion is granted, it sends a separate
  `ready`, and the phone's orientation at that moment is "level". If the
  visitor refuses motion and uses the drag fallback, the computer line says
  "No motion? I'll manage." *(My call: the spike reacted on the tap; reacting
  on the scan is the stronger moment.)*
- Tilt: the `<main>` content rotates in 3D (`perspective` +
  `rotateX`/`rotateY`), smoothed each frame, clamped to about ±28°. The
  phone's orientation when it connects is "level".
- Shake: each letter of "Pedro Primor" flies off at a random offset and
  angle, then springs back with a short stagger. The line escalates with
  each shake: "Please stop." → "I had just got settled." → "Fine. Again." →
  "You're enjoying this." (last one repeats).
- Phone leaves: page eases back to flat, QR returns, line says **"Phone
  left. It was nice while it lasted."** The visitor can scan again.
- A brief drop (screen lock, Safari backgrounded, network switch) is not a
  departure: the phone gets about 10 seconds to reconnect with a token held
  in memory before "Phone left" shows and its slot frees. *(My call.)*

### The phone side (`/p`, after scanning)

- A separate static page, `noindex`, styled like the homepage.
- Text: "The page on your computer would like a word." and a **Connect**
  button.
- On iPhone, before the dialog, a line sets it up in the same voice: "Your
  phone is about to ask if this page can feel it move. It can't do the trick
  otherwise. Say yes."
- After connecting: "Now look at your computer. Tilt this phone. Then shake
  it."
- If motion is refused or unavailable: "Fair. Drag your finger here
  instead." A touch area appears: dragging tilts, double-tap shakes.
- Opening `/p` with a missing or dead room shows a deadpan dead end with a
  link home, e.g. "This trick has already ended. The magician has left."

### The phone-only visitor (homepage on a phone)

- One muted line at the bottom: **"Shake your phone."**, fading in after the
  same 10 seconds.
- Motion needs a tap on iPhone, so the line is tappable there; the tap
  announces and triggers the dialog, as above. Android and others listen
  for shake without asking.
- Shake runs the same letter scatter and escalating lines, on the phone's
  own page.

### The build-up: small reactions

Each is one short muted line that appears in a fixed slot, stays a few
seconds and fades, without moving the layout. They react; they never list
what the visitor did. Draft set for v1:

| Trigger | Line (draft) |
|---|---|
| Copy the email address | "Copied. I'll pretend I didn't see." |
| Switch tabs and come back | "Oh. You're back." (once per visit) |
| Resize the window (computer) | "Careful, it's fragile." (once) |
| View Source | An HTML comment addressed to the reader |
| Open the DevTools console | A short note in the console that points at the phone trick |

A reaction shows at most once per visit. Reactions don't fire while the
phone trick is connected.

### Real-time relay

- A separate Worker (suggested name `primor-me-rooms`) defines the `Room`
  Durable Object with the WebSocket hibernation API. The Pages project binds
  it (`[[durable_objects.bindings]]` with `script_name`) and a Pages Function
  at `/api/room/:id` upgrades the request and forwards it to the room.
- A room accepts one computer and one phone. A second phone is refused with
  a message the phone page turns into a joke. Room ids are random and
  unguessable (at least 96 bits). A room is discarded when both sides have
  left, or after a short idle timeout.
- Messages are tiny JSON (`hello`, `ready`, `tilt {b, g}`, `shake`, `bye`). The phone
  sends tilt at most about 30 times a second. The relay forwards and stores
  nothing. No logging of message contents or IP addresses.

### Accessibility and comfort

- Reaction lines are announced through a polite live region.
- With `prefers-reduced-motion`, tilt is softened to a few degrees and the
  letter scatter becomes a short fade-and-return. The joke lines still
  appear.
- The QR image has alt text; the trick never hides or blocks content.

### Privacy

No cookies, no storage, nothing logged. The source comment confesses how
the trick works (one room, two sockets, nothing kept).

## Left to the builder

- How the QR code is generated (small client library loaded lazily, or SVG
  from the Pages Function), as long as first paint and Lighthouse are
  unaffected.
- File layout, how the Worker is deployed from CI (a second deploy step is
  expected, before `wrangler pages deploy`; the `CLOUDFLARE_API_TOKEN` secret
  may need the Workers Scripts edit permission added), and the exact idle
  timeout.
- Shake detection thresholds and tilt smoothing, tuned on real phones. The
  spike used acceleration above 18 m/s² with a 1.2 s cooldown, 33 ms tilt
  throttle, 0.15 smoothing per frame.
- Test strategy (the repo already runs Workers tests with
  `@cloudflare/vitest-pool-workers`).
- Final copy is Pedro's: the lines above are drafts.
