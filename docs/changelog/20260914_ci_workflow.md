# CI Workflow

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-14             |
| Ticket         | N/A                    |
| Severity       | N/A (infra, not a fix) |
| Author         | Claude Code            |

## Topic
Adds `.github/workflows/ci.yml` to run the project's typecheck, unit, and end-to-end suites automatically on every push to `main` and every pull request — the natural follow-up flagged at the end of the previous session (adding the Playwright e2e suite) but not built until now.

## Issues Found
N/A — new infrastructure, not a bug fix.

## Impact
None on the running app. Adds a required-CI-style gate for future PRs (typecheck → unit tests → e2e tests → build), all runnable with zero secrets since every external call the suites make is already mocked.

## Changes
- `.github/workflows/ci.yml` — single `test` job on `ubuntu-latest`, Node 22 (satisfies Vite 8's `^20.19.0 || >=22.12.0` engine requirement), `npm ci`, both `tsc --noEmit` configs, `npm test`, `playwright install --with-deps chromium` then `npm run test:e2e` (`CI: true` so Playwright's `reuseExistingServer` is off and it always starts a fresh dev server), a Playwright HTML report uploaded as an artifact only on failure, then `npm run build`.
- `README.md` — CI status badge at the top, linking to the workflow's Actions page.

## Features / Behaviour
No observable change to the running app.

## Plan / Phases
Single phase, complete. Not built (out of scope unless asked): a separate lint/format job, branch protection requiring this check, or a deploy step (Vercel already deploys independently on push).

## Solution
One job rather than splitting typecheck/unit/e2e/build into parallel jobs — the suites are fast enough locally (unit ~4s, e2e ~5s, build <1s) that the sequential single-job overhead is negligible next to Playwright's browser-install step, and it keeps the failure output linear and easy to read for a project this size. Node 22 was picked over pinning to a specific patch version so the workflow doesn't need bumping every time Node ships a security patch; `actions/setup-node`'s `cache: npm` keyed off `package-lock.json` keeps repeat runs fast without action on our part.

## Testing
Ran the exact command sequence the workflow uses locally, in order, against a clean `npm ci` install (not just the already-installed `node_modules`): both `tsc --noEmit` configs clean, `npm test` 225/225, `npm run test:e2e` 10/10, `npm run build` succeeds. Could not execute the workflow YAML itself (no local GitHub Actions runner), but validated it parses as YAML and every step is a command already verified to work standalone.

## Summary
Wired up CI so the typecheck/unit/e2e/build sequence this project already had runs automatically on every push and PR instead of only when someone remembers to run it locally, with zero secrets needed since nothing in the suites makes a real external call.
