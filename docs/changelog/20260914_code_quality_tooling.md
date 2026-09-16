# Code Quality Tooling — ESLint, CodeQL, SonarQube Cloud

| Field          | Value                  |
|----------------|------------------------|
| Date           | 2026-09-14             |
| Ticket         | N/A                    |
| Severity       | N/A (tooling, one real bug fixed as a byproduct) |
| Author         | Claude Code            |

## Topic
Adds three code-quality checks to CI, all free for this public repo: ESLint (new — the project had no linter at all), GitHub's CodeQL security scanner, and SonarQube Cloud static analysis (needs a one-time manual account link, prepared but not completable by an agent).

## Issues Found
Running the new ESLint config for the first time surfaced three real issues in existing code:
- `api/ocr.ts:22` — `let file: FormDataEntryValue | null = null` initializer was dead code, always overwritten in the very next statement (`no-useless-assignment`).
- `src/components/PromptPayModal.tsx:26` — a `useEffect` called `setState` synchronously in its early-return branch (`react-hooks/set-state-in-effect`); harmless in practice since the JSX only renders using that state when the branch's condition is false, but the pattern risks a cascading re-render and the effect can just return without it.
- `src/services/exportService.ts:150` — an unnecessary `\/` escape in a template-literal `</script>` tag; traced where the generated HTML string is actually used (`window.open()` on a Blob URL, never concatenated into another `<script>` block) and confirmed the escape was never load-bearing.

## Impact
None on the running app — all three fixes are no-op behavior changes (dead code removal, an unreachable setState, an unnecessary escape). CI now fails a PR that introduces a new lint error, and Playwright/coverage steps run against every push.

## Changes
- `eslint.config.mjs` (new) — flat config, `typescript-eslint` recommended + `eslint-plugin-react-hooks`/`react-refresh` scoped to `src/**`, separate global sets for `api/**` (Edge runtime) and `e2e/**`/`*.config.ts` (Node).
- `package.json` — `"lint": "eslint ."`, `"test:coverage": "vitest run --coverage"`.
- `vitest.config.ts` — added a `coverage` block (`v8` provider, `text` + `lcov` reporters).
- `sonar-project.properties` (new) — project key/org placeholders, source/test globs, points at `coverage/lcov.info`.
- `.github/workflows/codeql.yml` (new) — default CodeQL setup for `javascript-typescript`, push/PR/weekly-schedule triggers.
- `.github/workflows/ci.yml` — added `Lint` step; `Unit tests` now runs `test:coverage` instead of plain `test`; checkout gained `fetch-depth: 0` (SonarQube wants full git history for blame/new-code analysis); added a final `SonarQube Cloud scan` step guarded on `secrets.SONAR_TOKEN != ''` so it's skipped, not failed, until the account is linked.
- `README.md` — new "Code quality" section with the exact SonarQube Cloud linking steps (sign in, import repo, verify project key, generate token, add `SONAR_TOKEN` secret); commands list gained `lint`/`test`/`test:e2e`.
- `.gitignore` — `/coverage/`, `.eslintcache`.
- Three source-file fixes, see Issues Found.

## Features / Behaviour
No observable change to the running app. New for contributors: `npm run lint` and `npm run test:coverage` locally; CI now blocks on lint errors and CodeQL findings show up under the repo's Security tab.

## Plan / Phases
Single phase for ESLint and CodeQL — both fully live once this merges. SonarQube Cloud needs a manual step outside CI's reach: signing into sonarcloud.io, importing the repo, and adding the `SONAR_TOKEN` secret (README.md walks through it). Until then that CI step no-ops rather than failing.

## Solution
ESLint's flat-config was scoped per-directory (`src`/`api`/`e2e`) rather than one global config, since `api/`'s Edge runtime genuinely has both Node-like (`process.env`) and browser-like (`fetch`, `Request`) globals that don't match either environment's plugin defaults cleanly. The `.mjs` extension on the config file was a deliberate choice over adding `"type": "module"` to `package.json` — the latter would change how Node interprets every other `.js` file in the project (there happens to be none right now, but it's a bigger blast radius than renaming one file for no functional difference). SonarQube Cloud's CI step is guarded on the secret's presence rather than left to fail — a repo that hasn't linked the account yet shouldn't have a red CI check for a step nobody's configured.

## Testing
- `npm run lint` — clean (0 errors) after the three fixes; confirmed it was non-zero (3 errors) beforehand, so the config is actually catching things, not silently passing.
- `npm test` — still 225/225 after the three source fixes (none of them were behavior changes).
- `npm run test:coverage` — generates `coverage/lcov.info`; overall 82.67% statement / 67.83% branch coverage reported (not a target set here, just confirming the pipeline produces real numbers `SummaryScreen.tsx` and `exportService.ts` are the two lowest-covered files, both pre-existing gaps, not introduced by this change).
- `npm run test:e2e` — still 10/10.
- Both `tsc --noEmit` configs clean; `npm run build` unaffected.
- Validated both new workflow YAML files parse (`yaml.safe_load`); could not execute either workflow itself (no local GitHub Actions runner) — every command in them was run locally against a clean `npm ci` install first.

## Summary
Added ESLint (previously entirely absent from this project), GitHub CodeQL, and SonarQube Cloud to CI — all free for this public repo, CodeQL and ESLint fully live immediately, SonarQube needs one manual account-linking step documented in README.md. The first lint run caught three small real issues, now fixed.
