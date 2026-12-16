# primor.me

Personal site: one static HTML page ([`index.html`](index.html)), no client-side JavaScript. Vite only injects the meta tags and analytics.

**Live:** https://primor.me

## Stack

- **Frontend:** plain HTML and CSS, built with Vite
- **Hosting:** Cloudflare Pages (static `dist/`)
- **API:** Cloudflare Pages Function at `/api/contact` ([`functions/api/contact.ts`](functions/api/contact.ts)) → [Resend](https://resend.com) for email
- **CI/CD:** GitHub Actions ([`.github/workflows/vite.yml`](.github/workflows/vite.yml))

## Prerequisites

- **Node.js 22** (matches CI `node-version`)
- **npm** (lockfile: `package-lock.json` → use `npm ci`)

## Getting started

```bash
npm ci
npm run dev          # Vite only → http://localhost:5173
npm run preview      # after build
```

`npm run dev` does **not** run the contact API. No page uses it right now, but the Function is still deployed.

## Local development with contact API

```bash
cp .dev.vars.example .dev.vars   # add RESEND_API_KEY + TURNSTILE_SECRET_KEY
cp .env.example .env             # optional: VITE_CF_WEB_ANALYTICS_TOKEN
npm run dev                      # terminal 1 → Vite on :5173
npm run dev:full                 # terminal 2 → Wrangler Pages + Functions on :8788
npm run dev:rooms                # terminal 3 → rooms Worker (Durable Object relay)
```

The **rooms Worker** (`workers/rooms`, `primor-me-rooms`) holds the `Room` Durable Object that relays the phone-to-desk WebSocket; the Pages Function `/api/room/:id` forwards to it. Run `npm run dev:rooms` alongside `dev:full` (start it first). CI deploys it before Pages, so the `CLOUDFLARE_API_TOKEN` needs **Workers Scripts: Edit** permission as well as Pages.

- **First deploy is manual.** Pages (previews included) refuses to deploy a project whose `ROOMS` binding points at a Worker that doesn't exist yet. Before pushing any branch that has the binding in `wrangler.toml`, run once: `npx wrangler deploy --config workers/rooms/wrangler.toml`.
- **Previews share the production Worker.** CI deploys `primor-me-rooms` only from `main`; every PR preview talks to that same production Worker. Keep relay protocol changes backward compatible, or deploy the Worker first.
- The room accepts sockets only from `https://primor.me`, `https://*.primor-me.pages.dev` and `http://localhost` / `127.0.0.1` (any port). A room with no phone in it closes after 20 minutes. For a quicker local check: `npx wrangler dev --config workers/rooms/wrangler.toml --var ROOM_IDLE_MS:15000`.

Open **http://localhost:8788** (not 5173) so `/api/contact` hits the local Function.

Variables from [`.dev.vars.example`](.dev.vars.example) and [`.env.example`](.env.example):

| Variable | File | Required | Purpose |
|----------|------|----------|---------|
| `RESEND_API_KEY` | `.dev.vars` | Yes (for send) | Resend API key |
| `CONTACT_TO_EMAIL` | `.dev.vars` | No | Inbox (default `hello@primor.me`) |
| `RESEND_FROM_EMAIL` | `.dev.vars` | No | From header (default in code) |
| `TURNSTILE_SECRET_KEY` | `.dev.vars` | Yes (for `dev:full`) | Server-side Turnstile verify |
| `VITE_TURNSTILE_SITE_KEY` | `.env` | No | Client widget (hidden if unset) |

For local Turnstile testing, use Cloudflare [test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/):

- Site key: `1x00000000000000000000AA` (always passes)
- Secret: `1x0000000000000000000000000000000AA`
- Dummy response token: `1x000000000000000000000000AA`

`.dev.vars` and `.env` are gitignored; never commit secrets.

## Development

```bash
npm run dev          # Vite dev server (http://localhost:5173)
npm run dev:full     # Vite + Pages Functions via Wrangler
npm run preview      # preview production build locally
npm run lint
npm run typecheck
npm run build
```

Pull requests and pushes to `main` run lint, typecheck, tests, and build via GitHub Actions. Only merges to `main` (and manual workflow runs) deploy to Cloudflare Pages.

## Lighthouse CI

The `check` job runs Lighthouse CI on `dist/index.html` and `dist/404.html` ([`lighthouserc.json`](lighthouserc.json)), 3 runs each.

```bash
npm run lighthouse
```

## Testing

```bash
npm test          # single run (CI)
npm run test:watch
```

Contact API tests use mocked Resend and Turnstile HTTP calls plus an isolated Miniflare KV binding from [`wrangler.toml`](wrangler.toml). No `.dev.vars` file is required for `npm test`. Contact notification HTML is rendered with React Email in [`functions/lib/contact/`](functions/lib/contact/).

### Contact API observability

The contact handler emits one JSON object per line via [`functions/lib/contact/logger.ts`](functions/lib/contact/logger.ts). Pages Functions do not support the Workers `[observability]` block in [`wrangler.toml`](wrangler.toml); use live log streaming instead.

| Task | How |
|------|-----|
| Local Functions logs | Run `npm run dev:full`, POST to `/api/contact`, and read logs in the Wrangler terminal |
| Live tail | `npx wrangler pages deployment tail --project-name primor-me` |
| Production | Cloudflare dashboard → **Workers & Pages** → `primor-me` → deployment → **View details** → **Functions** (live stream; filter output for `service:contact-api`) |

**Logged events**

| Event | HTTP status | When |
|-------|-------------|------|
| `forbidden_origin` | 403 | Origin/Referer not on allowlist |
| `misconfigured` | 503 | Missing `RESEND_API_KEY`, `TURNSTILE_SECRET_KEY`, or `CONTACT_RATE_LIMIT` |
| `turnstile_failed` | 400 | Turnstile verification failed |
| `rate_limited` | 429 | More than 5 submissions from one IP per hour |
| `resend_failed` | 502 | Resend API returned a non-OK response |
| `email_sent` | 200 | Message accepted by Resend |

Message bodies, Turnstile tokens, API keys, and full sender addresses are **never** logged. Rate-limit events may include `clientIp` for abuse debugging.

## Environment variables and secrets

### Local / build (optional)

| File | Used for |
|------|----------|
| [`.env.example`](.env.example) | Copy to `.env` if needed; `VITE_CF_WEB_ANALYTICS_TOKEN` for local production builds |
| [`.dev.vars.example`](.dev.vars.example) | Copy to `.dev.vars` for `dev:full` |

### Production

| Secret / setting | Where | Used for |
|------------------|-------|----------|
| `RESEND_API_KEY` | Cloudflare Pages → Settings → Environment variables | Contact API |
| `CONTACT_TO_EMAIL`, `RESEND_FROM_EMAIL` | Same (optional) | Contact overrides |
| `TURNSTILE_SECRET_KEY` | Pages env (Production + Preview) | Turnstile siteverify |
| `VITE_TURNSTILE_SITE_KEY` | GitHub Actions secret | Turnstile widget on deploy build |
| `VITE_CF_WEB_ANALYTICS_TOKEN` | GitHub Actions secret | Analytics beacon on deploy build |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | GitHub Actions secrets | `wrangler pages deploy` |

### Contact form hardening (Turnstile + KV)

The contact API layers **origin allowlist**, **honeypot**, **Turnstile**, and **KV rate limiting** (5 submissions per IP per hour) before calling Resend.

#### Cloudflare dashboard (one-time)

1. **Turnstile** → create a widget for `primor.me` (Managed mode recommended). Copy the **site key** (build-time) and **secret key** (Pages env).
2. **KV** — create the rate-limit namespace (requires `CLOUDFLARE_API_TOKEN` locally):

   ```bash
   npx wrangler kv namespace create CONTACT_RATE_LIMIT
   npx wrangler kv namespace create CONTACT_RATE_LIMIT --preview
   ```

   Paste the returned `id` and `preview_id` into [`wrangler.toml`](wrangler.toml) (`CONTACT_RATE_LIMIT` binding).
3. **Pages** → project `primor-me` → **Settings → Functions**:
   - Bind KV namespace `CONTACT_RATE_LIMIT` to the namespace above.
   - Add `TURNSTILE_SECRET_KEY` for Production and Preview (same vars as Resend).

4. **GitHub** → repository secret `VITE_TURNSTILE_SITE_KEY` (site key from step 1).

Rate limits apply per IP (`CF-Connecting-IP`). Users behind shared NAT may share a cap; acceptable for a personal portfolio.

## Analytics

Traffic is measured with [Cloudflare Web Analytics](https://developers.cloudflare.com/analytics/web-analytics/) (cookieless JavaScript beacon).

### Cloudflare setup

1. In the Cloudflare dashboard, open **Analytics & Logs → Web Analytics** for the account that owns `primor.me`.
2. **Add a site** → `primor.me` (or select the existing zone).
3. Choose **Enable with JavaScript** and copy the `token` value from the `data-cf-beacon` attribute in the snippet.

### Production builds

Add the token as a GitHub Actions repository secret named `VITE_CF_WEB_ANALYTICS_TOKEN` (Settings → Secrets and variables → Actions). Production deploys inject the beacon at build time; builds without the secret stay analytics-free.

### Local verification

The dev server does not load analytics unless the env var is set. To check a production build locally:

```bash
VITE_CF_WEB_ANALYTICS_TOKEN=<your-token> npm run build && npm run preview
```

Inspect page source in `dist/index.html` and confirm the `beacon.min.js` script is present. Visits appear in the Cloudflare Web Analytics dashboard within ~30 minutes (not real-time).

## Deployment

- Push to `main` → Actions `check` then `deploy` to Cloudflare Pages project `primor-me`
- Pull requests → `check` only (lint, typecheck, test, build, Lighthouse on home and 404)
- Manual: `workflow_dispatch` in GitHub Actions
- Functions under `functions/` deploy automatically with Pages
- Unknown paths serve the custom `404.html` with HTTP **404** (built from the second Vite entry). Do not re-add `/* /index.html 200` to [`public/_redirects`](public/_redirects) unless you introduce client-side routing; hash links (`/#contact`) still load `/` first.

## Project layout

```
index.html              # the whole site
404.html                # not-found page
src/lib/                # meta tags and JSON-LD injected at build
functions/api/          # contact handler (no page uses it right now)
functions/lib/contact/  # React Email template + render helper
public/                 # favicon, robots, sitemap, redirects
```
