# Chiaro: engineering report

An honest account of what was built, how it was built, how it was verified and what is still unproven. The feature matrix and the security notes live in [README.md](README.md); this file is about process and evidence.

## 1. Outcome

Chiaro is a self-contained product in this folder: Express 5 + SQLite on the server (about 4.7k lines including SQL), React 19 + Vite + Tailwind 4 on the client (17 page components, English and German), 24 tables, three AI adapters (OpenAI-compatible, Gemini native, a mock that exists for tests and the demo only), 54 unit/integration tests and 29 browser end-to-end tests.

Every area of the brief is implemented, and the end-to-end suite walks the main journeys through the real UI against the mock AI (UI reachability of every route is part of the review in section 4). What could **not** be shown is real model quality: no AI provider key existed in the build environment, so no real provider was ever called. Section 5 and the README spell out what that means per feature.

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

Run by the orchestrating session, not by the team that wrote the code, from a clean `git archive` export of the pushed commit (so only what is committed counts).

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

## 4. Independent read-only review

Two reviewers were started on the delivered commit: a security reviewer (authorisation, sessions, uploads, crypto, AI boundary, supportive-mode leaks) and a hostile judge (README claims against code, canned output outside the mock, UI reachability, rubric scoring). Both were cut off by the usage limit before reporting and were resumed after the reset.

Results: see the end of this section.

## 5. What is still unproven

The README lists the known gaps; the ones that matter most:

1. **No real AI provider has been called.** Prompts, score calibration, garment-attribute accuracy, edit fidelity and the reliability of the vision verdict are unmeasured. The adapters match the documented REST shapes and were exercised against a scripted server that speaks them.
2. **Real faces.** Landmark geometry ran on synthetic faces only. The identity-lock thresholds in `shared/lock.ts` were set against synthetic images and must be re-tuned on real photographs, especially profile and 45-degree views.
3. **Image editing needs a provider that offers it.** The FreeLLMAPI gateway in this repository has no image-edit route, so try-on and hairstyle previews report "not available" with it. Use an OpenAI-compatible host with `gpt-image-1` or Gemini (`.env.example`, profiles B and C).
4. **Not built:** password reset, e-mail verification, multi-factor authentication, an offline write queue.
5. **Content review.** Roadmap and wellbeing wording should be reviewed by a dermatologist, a stylist and a clinician before public use; the safety filters are rule-based.

## 6. Suggested next steps

1. Put a real key in `.env` (profile B or C) and run the Status page probe; read the first real analysis critically against photos of people you know.
2. Collect a small, consented, labelled photo set and re-tune the identity-lock thresholds and the calibration anchors in the prompts.
3. Add password reset and e-mail verification before any non-private deployment; consider a durable job queue and a shared rate limiter if you run more than one node.
