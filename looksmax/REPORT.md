# Chiaro: engineering report

An honest account of what was built, how it was built, how it was verified and what is still unproven. The feature matrix and the security notes live in [README.md](README.md); this file is about process and evidence.

## 1. Outcome

Chiaro is a self-contained product in this folder: Express 5 + SQLite on the server (about 4.7k lines including SQL), React 19 + Vite + Tailwind 4 on the client (17 page components, English and German), 24 tables, three AI adapters (OpenAI-compatible, Gemini native, a mock that exists for tests and the demo only), 77 unit/integration tests in 5 files and 32 browser end-to-end tests (final tree, section 4).

Every area of the brief is implemented, and the end-to-end suite walks the main journeys through the real UI against the mock AI (UI reachability of every route was part of the review in section 4; the three routes that had no screen at that point have one now). What could **not** be shown is real model quality: no AI provider key existed in the build environment, so no real provider was ever called. Section 5 and the README spell out what that means per feature.

## 2. How it was built

1. **Spec first.** `SPEC.md` (acceptance criteria per feature, hard constraints, safety rules) and `RUBRIC.md` (100 points, four hard gates that cap a build at 50) were written before any code.
2. **Four competing builds.** Four independent agent teams built the same spec in isolated git worktrees: *Noir*, *Lab*, *Atelier* and *Coach*.
3. **The budget cut the competition short.** The account-wide five-hour usage limit stopped every team twice. The plan changed from "four full builds, then a three-judge panel" to successive halving:
   - *Coach* was eliminated first: a syntax error in its safety filter (`filters.ts`) and no tests.
   - *Lab* had a complete server (15 route files, 4 test files committed) but its client was never committed; it existed only as untracked files in the worktree.
   - *Atelier* had committed 5 client pages and 1 test file.
   - *Noir* delivered everything: 17 pages, 10 test files and the Playwright suite, so it received the remaining budget.
4. **What "the best version won" means here.** Noir won on the facts of what each team had committed when the budget ran out, not on a full three-judge scoring. The Lab and Atelier branches were not pushed (only the designated branch may be) and exist only in the build sandbox.
5. **Hand-off checks** (section 3) and a **read-only review** (section 4) replaced the judge panel.

## 3. Independent verification of the delivered commit

Run by the orchestrating session, not by the team that wrote the code, from a clean `git archive` export of the delivered commit (so only what is committed counts). These are the numbers for that commit; the numbers for the final tree, after the review round, are in section 4.

| Check | Result |
|---|---|
| `npm ci` | 242 packages |
| `npm run typecheck` (server, client, e2e; strict) | clean |
| `npm test` (Vitest 5, real SQLite, in-process mock AI) | 54 / 54 |
| `npm run build` | ok; main bundle 360 kB (117 kB gzip), face-model code split out |
| `npm run test:e2e` (Playwright, production build, three servers) | 29 / 29, about 1.4 minutes |
| `npm audit` | 0 vulnerabilities |
| Zero-configuration `npm start` | starts, serves the client, strict CSP and Permissions-Policy, generates a development master key |
| `npm run demo` | starts mock AI + app, seeds through the public API; signing in as the demo user returns 26 photos, 7 garments, 12 roadmap items, 1 analysis, 3 progress entries |

Not run: HawkScan (no `HAWK_API_KEY` in the environment), any load or soak test, Firefox or Safari.

### Source review by the orchestrator, and its one finding

Read directly: the app shell, session and CSRF guard, photo routes, every route that accepts a photo or item id, the encrypted blob store, the crypto helpers, the configuration loader, the HTML export and a scan for raw-HTML sinks in the client.

- Every photo id taken from a request body is resolved against the signed-in user (`photos.row(userId, id)`), every item lookup carries `AND user_id = ?`, blob references are validated against a strict pattern before any path is built, and ciphertext is bound to its reference through the AEAD additional data.
- The printable roadmap escapes every field and answers with its own `default-src 'none'` policy.
- **Finding, fixed:** passwords were hashed with scrypt N=2^14, p=1, below current guidance. It is now N=2^15, r=8, p=3 (about 32 MiB and 200 ms per hash here). Parameters are stored inside each hash, so existing hashes still verify. Re-verified end to end after the change (commit `e304075`).

## 4. Independent read-only review, what it found, what was done about it

Two reviewers read the delivered commit without being allowed to change it: a **security reviewer** (authorisation, sessions, uploads, crypto, the AI boundary, supportive-mode leaks) and a **hostile judge** (README claims checked against code, canned output outside the mock, UI reachability, rubric scoring). Both were cut off by the usage limit once and were resumed after the reset. Every finding below was checked against the code before a fix was written, and each code fix comes with a test. (I did not revert the fixes one by one to watch each new test fail, so "the test would catch a regression" is expected, not demonstrated.)

### Hostile judge: 75.5 / 100, all four hard gates passed

| Criterion (weight) | Score | The judge's reason |
|---|---|---|
| A Functional completeness (25) | 7.5 | All nine areas reachable; minus no single photo or preview delete, no analysis history screen |
| B AI integration and honesty (20) | 7.5 | Real adapters, repair retry, ensemble, probe; no real-provider run; lock measured after restoration |
| C Security, privacy, safety (15) | 8 | Consent gate, per-user AES-GCM, CSRF, server-side supportive mode; audit rows survived deletion |
| D Design and UX (20) | 7.5 | Coherent dark system, ARIA roles, mock banner everywhere; judged from code, not rendered |
| E Engineering quality (15) | 7.5 | Strict TS, migrations, tests; two tautological tests, README overclaims |
| F Insight and delight (5) | 7 | Uncertainty, within-noise deltas, explained outfit scores, printable roadmap |

Of twelve README claims it checked, nine held. Three failed: export and delete, the identity lock, and "not configured". It found no canned AI output reachable outside the mock except one roadmap path.

| # | Judge's defect | Outcome |
|---|---|---|
| 1 | Export missed sessions, AI jobs and AI cache; the audit log survived account deletion | **Fixed.** Export now holds every table with a `user_id` column (a test enumerates the schema) plus a session list without ids or tokens; delete removes the account's audit entries and leaves one anonymous `account_deleted` row |
| 2 | Identity-lock similarity is measured on the already restored image; `rawHeadSsimWarn` unused; body drift untested | **Documented, not changed.** That is how a paste-back lock works: the restored regions are identical by construction, so the metric guards seams and edge bleed. The raw drift is displayed, not gated (a real edit model almost always changes the face, and the paste-back is the guarantee). Body changes outside the protected regions rely on the vision verdict and are untested against real drift |
| 3 | With the default gateway not running, text and vision features showed a bare error instead of the "not configured" card | **Fixed.** A refused connection to a local address is now `not_configured` with the exact variables to set; a remote host that fails stays `unavailable`. Tested against a closed local port |
| 4 | Roadmap items copied from the lifestyle check carried a canned cost, effort and impact | **Fixed.** Stored and shown as "not rated" in the app and in the printable export |
| 5 | Two tautological tests; a progress test that silently returned | **Fixed.** Evidence level is asserted against the enum, and the progress comparison is a deterministic front-versus-front and front-versus-profile pair |
| 6 | Routes without a screen: delete one photo, delete one preview, analysis history | **Fixed.** Settings lists the face and full-body photos with a delete button. Deleting one also removes the hairstyle previews and try-ons made from it; written analyses and the body profile stay and show a "photo deleted" placeholder; an image that belongs to a garment, check-in, try-on or preview is refused with `409`. The preview dialog has a delete button, and the Face page lists earlier analyses and opens an older one. API tests plus three e2e tests; layout checked by the screenshot audit |
| 7 | Client-supplied geometry was prompted as "computed deterministically" | **Fixed in wording and hygiene.** The prompt now says the numbers are reported by the user's browser, unverified, to be reconciled with the image; free-text limit notes are sanitised. The server still cannot verify them |
| 8 | Capsule gaps ignore lifestyle; saved critiques were truncated JSON; AI-off garment defaults were labelled "manual" | **Fixed / documented.** Critiques are stored whole against a schema; defaults are labelled `default` with low confidence and a visible notice; the README now says the capsule comes from a fixed template per aesthetic and climate |

### Security reviewer: 5 medium, 3 low, six areas with no finding

| # | Finding | Outcome |
|---|---|---|
| 1 medium | Any signed-in user could loop `GET /api/status?deep=1&force=1` and burn provider quota outside the budget; anonymous callers triggered probes and saw provider error text | **Fixed.** Live probes need a session and are limited to 10 per 10 minutes per user; anonymous callers get a reduced view with no host, error text, latency or environment names |
| 2 medium | Hard delete left the user id, IP and supportive-mode reasons in the audit log | **Fixed** (see judge defect 1) |
| 3 medium | In supportive mode `/api/progress` still returned numeric deltas; the export contains raw scores | **Progress fixed.** `comparison` and `overall` are withheld server-side while supportive. The export intentionally keeps the raw stored data: it is the user's own data and a data-portability right, and it is an explicit download, not something the interface pushes at them |
| 4 medium | Safety filter was English-only and missed ethnicity guesses such as "East Asian"; precheck notes and try-on or hair verdict reasons were never filtered | **Fixed, still rule-based.** German and English patterns, descent and demonym phrasings, tightened fasting thresholds, NFC normalisation; the precheck notes and both verdict reasons go through the same filter. Clothing colours ("a black shirt", "ethnic print") are deliberately not flagged. New phrasing can still slip through |
| 5 medium | No cap on photos or bytes per account; one account could fill the disk | **Fixed.** 1500 photos and 2 GiB per account by default (`MAX_PHOTOS_PER_USER`, `MAX_STORAGE_MB_PER_USER`), refused with 403 before anything is written |
| 6 low | Geometry limits, garment names and quiz notes entered prompts raw | **Fixed.** Wrapped as quoted data with a length cap; covered by prompt-capture tests |
| 7 low | Analysis and style notes were never screened for distress; supportive mode could be switched off with one request | **Screening fixed.** **Switch-off is by design:** the user owns that choice, each change is written to the audit log, and an elevated screening or distress language switches the mode back on |
| 8 low | Per-email login counter locked out any known address; re-authentication used the loose limiter; limiter tables unbounded | **Fixed.** Budgets per IP, per (account, IP) pair and a higher per-account ceiling; password change and delete share a strict limiter; tables are LRU-bounded at 20 000 keys |

No finding: authorisation and IDOR (every route is owner-scoped), the upload pipeline, crypto and key lifecycle, secrets or photos in logs, mass assignment, SQL injection and error leaks, session fixation, CSRF, logout-everywhere and password-change rotation.

### Final verification (the tree that was pushed)

One chain, run after the last code change, from this folder:

| Check | Result |
|---|---|
| `npm run typecheck` (server, client, e2e; strict) | clean |
| `npm test` | 77 / 77 in 5 files: `core` 19, `ai-gateway` 18, `features` 29, `geometry` 6, `prompt-hygiene` 5 |
| `npm run build` | ok; main bundle 364 kB (119 kB gzip) |
| `npm run test:e2e` | 32 / 32, 1.8 minutes |
| `npm audit` | 0 vulnerabilities |
| Screenshot audit (every page at 390 x 844 and 1440 x 900, English and German, 52 views) | clean: no horizontal overflow, clipped text, raw i18n key, console error or failed request |

**Not run:** HawkScan (no `HAWK_API_KEY`), any load or soak test, Firefox or Safari. Nothing here has ever been run against a real AI provider.

## 5. What is still unproven

The README lists the known gaps; the ones that matter most:

1. **No real AI provider has been called.** Prompts, score calibration, garment-attribute accuracy, edit fidelity and the reliability of the vision verdict are unmeasured. The adapters match the documented REST shapes and were exercised against a scripted server that speaks them.
2. **Real faces.** Landmark geometry ran on synthetic faces only. The identity-lock thresholds in `shared/lock.ts` were set against synthetic images and must be re-tuned on real photographs, especially profile and 45-degree views. Even on the synthetic try-on fixture the head threshold is cleared by only about 0.02 (it was a coin flip before the fixture's film grain was lowered, which showed up as one flaky test in the last round).
3. **Image editing needs a provider that offers it.** The FreeLLMAPI gateway in this repository has no image-edit route, so try-on and hairstyle previews report "not available" with it. Use an OpenAI-compatible host with `gpt-image-1` or Gemini (`.env.example`, profiles B and C).
4. **Not built:** password reset, e-mail verification, multi-factor authentication, an offline write queue.
5. **Content review.** Roadmap and wellbeing wording should be reviewed by a dermatologist, a stylist and a clinician before public use; the safety filters are rule-based (English and German) and can miss phrasing nobody thought of.
6. **Landmarks are reported by the browser.** The server validates their shape and range, labels them as unverified in every prompt, and cannot recompute them; a hostile client could send invented geometry, which affects only that user's own analysis.
7. **The identity lock is strongest where it is deterministic.** Face, hair and background are pasted back from the original. A change to the body or the garment fit outside those regions is judged only by the model's vision verdict, and that was only ever exercised against the scripted mock.
8. **Deleting one photo is narrower than deleting the account.** It removes the photo and what was made from it. Written results stay on purpose (analyses, body profile), and cached model answers (`ai_cache`, per account, keyed by a content hash) are not purged for a single photo; they are in the export and go with the account. Only the photo route has an automated authorisation test; the other delete routes were found owner-scoped in review.
9. **Single process.** SQLite, in-memory limiters and the in-process job runner assume one node behind one TLS proxy.

## 6. Suggested next steps

1. Put a real key in `.env` (profile B or C) and run the Status page probe; read the first real analysis critically against photos of people you know.
2. Collect a small, consented, labelled photo set and re-tune the identity-lock thresholds and the calibration anchors in the prompts.
3. Add password reset and e-mail verification before any non-private deployment; consider a durable job queue and a shared rate limiter if you run more than one node.
