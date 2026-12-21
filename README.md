# HarnKao — หารข้าว

[![CI](https://github.com/Swtouu/harnkao-react/actions/workflows/ci.yml/badge.svg)](https://github.com/Swtouu/harnkao-react/actions/workflows/ci.yml)

Trip expense splitter for groups. Track who paid what, split costs equally or with custom amounts per person, and calculate the minimum transfers needed to settle up.

No account required. All data stays in your browser.

**Live app:** [harnkao.vercel.app](https://harnkao.vercel.app)

## Features

- **People & expenses** — add trip members, log expenses with description, amount, date, notes, and one of 14 categories (Food, Cafe, Dessert, Drinks, Groceries, Hotel, Transport, Flight, Activity, Entertainment, Shopping, Health, Gift, Other)
- **Scan a receipt** — tap "📷 Scan receipt", pick or photograph a bill, and the app reads the total, date, and merchant name off it using cloud OCR (with an on-device English + Thai OCR fallback when the cloud is unavailable) and starts a new expense pre-filled with them. Double-check the detected fields since OCR isn't perfect
- **Flexible splitting** — split each expense equally among selected people, or enter custom amounts per person with a live balance check
- **Multi-currency** — 12 currencies with live exchange rates (1-hour cache, offline estimates as fallback); each expense pins its rate at entry time
- **Settlement calculator** — computes the minimum number of transfers to settle all debts; mark individual transfers as paid
- **PromptPay QR** — tap 📱 QR on any transfer to show a scannable Thai PromptPay QR with the exact amount pre-filled; works with any Thai banking app
- **Summary dashboard** — total spent, per-person balances, and spending breakdown by category
- **Share via URL** — the whole trip is gzip-compressed into a single link; no server stores your data. Optional link shortening via TinyURL. Opening an updated link for the same trip updates it in place (no duplicates)
- **Export** — print-ready PDF or PNG image of the trip summary
- **Multiple trips** — switch between trips, all persisted locally
- **Dark mode**, installable **PWA**, works offline

## How to use

1. **Add people** — on the Expenses tab, type each person's name and press Enter.
2. **Add expenses** — click "+ Add expense", fill in what it was, the amount and currency, who paid, and how to split it (Equal or Custom). Category, date, and notes are optional. Or tap "📷 Scan receipt" to start an expense with the amount pre-filled from a photo.
3. **Check the summary** — the Summary tab shows total spent, per-person balances, category breakdown, and exactly who should pay whom.
4. **Settle up** — as people pay each other back, tick off the transfers. Editing any amount resets the settled marks, since the math changed.
5. **Share** — hit "Share trip", copy the link (or shorten it), and send it to your friends. Opening the link loads the full trip into their browser.
6. **Export** — from the Summary tab, save the trip as a PDF or PNG to keep or post in the group chat.

## Privacy

- **No accounts and no sign-up.** A trip that has not enabled cloud sync stays in your browser's localStorage.
- **Cloud-synced public trips** are stored on the server. Anyone with the `?t=` share link can read and edit that trip, including receipt photos. Only the device that first created the trip can delete the cloud copy.
- **Cloud-synced private trips** need the trip password. A new password must be at least 8 characters. Existing shorter passwords still unlock.
- **Local share links** (`?d=`) still embed the trip in the URL. Anyone with that link can read the trip data.
- **Opening a link updates your copy.** If you already have the trip a link refers to, opening it replaces your local version with the link's version (your "paid" ticks are kept). Only open trip links from people you're actually splitting with.
- **PromptPay numbers travel with the trip.** If you save PromptPay numbers, they're included in share links so friends can pay you — only share the link within the group.
- **Link shortening is optional.** If you use "Shorten link", the full URL is sent to TinyURL to create the short alias.
- **Receipt scanning uploads the photo to the OCR service** (opentyphoon.ai) to read it — only the receipt image, no trip or expense data. If the service is unavailable the app falls back to on-device OCR and the image stays in your browser.
- **Receipt photos on a cloud-synced trip** are stored in private object storage and opened through a short-lived signed link. Deleting the expense or trip also deletes those stored photos.
- **Exchange rates** are fetched from exchangerate-api.com — the request contains no trip data.
- The site uses Vercel Analytics for anonymous page-view counts only.
- **Local-only trips live on your device.** Clearing browser data deletes trips that were never cloud-synced. Use the share link or PDF export as a backup if needed.

## Running locally

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

```bash
# Type-check
node_modules/.bin/tsc --noEmit

# Lint
npm run lint

# Unit tests
npm test

# Unit tests with coverage (feeds SonarQube Cloud, see below)
npm run test:coverage

# End-to-end tests (Playwright)
npm run test:e2e

# Production build
npm run build
```

## Code quality

`.github/workflows/ci.yml` runs typecheck, lint, unit tests, e2e tests, and build on every push/PR — see the CI badge above. Two more checks run automatically with no setup needed:

- **CodeQL** (`.github/workflows/codeql.yml`) — GitHub's own semantic security scanner. Free for public repos, no account or secret required; results show up under the repo's Security tab.
- **SonarQube Cloud** — deeper static analysis (code smells, duplication, complexity) plus the coverage numbers `npm run test:coverage` already produces. Free for public repos, but needs a one-time link:
  1. Sign in to [sonarcloud.io](https://sonarcloud.io) with GitHub and import this repo.
  2. Confirm the project key/organization it assigns match `sonar-project.properties` — update that file if they don't.
  3. Generate a token (My Account → Security) and add it as the `SONAR_TOKEN` repo secret (Settings → Secrets and variables → Actions).
  4. The CI workflow's last step picks it up automatically — it's skipped (not failed) until the secret exists.

## Deployment

Deployed on Vercel (`vercel.json`: Vite framework preset, SPA rewrite, `api/ocr.ts` given an explicit 25s `maxDuration` since its own upstream OCR call already waits up to 20s). Push to `main` to redeploy automatically.

### Environment variables (Vercel project settings → Environment Variables)

| Variable | Required for | Notes |
|---|---|---|
| `OPENTYPHOON_API_KEY` | Cloud receipt OCR (`api/ocr.ts`) | Without it the endpoint 503s and the app falls back to on-device Tesseract — not a hard deploy requirement. |
| `SUPABASE_URL` | v2 cloud sync (`api/trip.ts`, `api/trip-access.ts`) | Server-only, never `VITE_`-prefixed — must not reach the client bundle. |
| `SUPABASE_SERVICE_ROLE_KEY` | v2 cloud sync | Same as above; bypasses RLS. See `supabase/README.md` for the one-time schema setup. |
| `SUPABASE_RECEIPTS_BUCKET` | Receipt attachments (`api/receipt.ts`) | Optional — defaults to `receipts`. See `supabase/README.md` for the one-time Storage bucket setup. |

v2 cloud sync additionally needs a **Vercel Edge Config store** linked to the project, with its `cloud_sync_enabled` key set to `true` — `api/flags.ts` reads it via the auto-injected `EDGE_CONFIG` connection string, not a variable you set by hand. See `supabase/README.md` for the full setup.

For local dev, set the same variables in `.env.local` (already gitignored).
