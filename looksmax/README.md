# Chiaro

**A private stylist and an honest appearance coach, built on real AI integration.**

Chiaro looks at your photos the way a good stylist would. It measures what can be measured, says plainly what it cannot know, and then shows the result on your own body: a wardrobe that understands you, a virtual try-on that is not allowed to change your face, and a lookbook you keep. The art direction is "noir": a private showroom at night, graphite and black, one champagne highlight, big photographs as the hero of every screen.

![Studio](docs/screenshots/01-studio.jpg)

| | |
|---|---|
| ![Face analysis](docs/screenshots/02-face-analysis.jpg) | ![Virtual try-on](docs/screenshots/03-tryon-identity-lock.jpg) |
| ![Wardrobe](docs/screenshots/04-wardrobe.jpg) | ![Roadmap](docs/screenshots/05-roadmap.jpg) |
| ![Progress](docs/screenshots/06-progress.jpg) | ![Sign in](docs/screenshots/07-sign-in.jpg) |

![Phone, 390 x 844: studio, wardrobe, try-on](docs/screenshots/08-phone.jpg)

All screenshots were taken from the running app with `npm run demo`: synthetic, generated placeholder faces and garments, answered by the scripted mock AI. No real person appears anywhere in this repository.

## Quickstart

Requires Node 22.12 or newer. Everything lives in this folder; it is its own package, not a workspace.

```bash
npm ci
npm run build
npm start                    # http://localhost:4000   (PORT=... to change)
```

With no AI provider configured the app starts and works: every AI feature shows an explicit "AI is not configured" card with the exact environment variables to set, while wardrobe, outfit engine, progress tracking, instruments, export and delete keep working.

**See every screen in one command** (synthetic data, scripted mock AI, permanent "MOCK AI" banner):

```bash
npm run build && npm run demo      # http://localhost:4140
# sign in with demo@chiaro.test / demo-passphrase-2024
```

**Production**: run behind TLS and give it a master key. The server refuses to start in production without one.

```bash
NODE_ENV=production MASTER_KEY=$(openssl rand -hex 32) PUBLIC_ORIGIN=https://chiaro.example.com npm start
```

Configuration is read from the environment and from an optional `./.env`; every variable is documented in [`.env.example`](.env.example).

### Scripts

| Command | What it does |
|---|---|
| `npm run build` | Vite production build of the client, TypeScript build of the server, copies the MediaPipe WASM and the SQL migrations |
| `npm start` | Serves API and built client from one Node process (`PORT`, default 4000) |
| `npm run dev` | API with watch mode on `PORT` (4140) plus the Vite dev server with hot reload |
| `npm run typecheck` | `tsc --noEmit` for the server, the client and the e2e project, all strict |
| `npm test` | Vitest: unit and integration tests against a real SQLite database and an in-process mock AI |
| `npm run test:e2e` | Playwright through the real UI against the production build (starts its own servers on 4140, 4141, 4143) |
| `npm run mock-ai` | The scripted OpenAI-compatible mock AI on port 4141 (tests and demo only) |
| `npm run demo` | Mock AI plus built app plus a seeded demo account |
| `npm run seed:demo` | Seeds a demo account through the public HTTP API into an already running mock-AI server (`BASE_URL`, `DEMO_EMAIL`, `DEMO_PASSWORD`) |
| `node scripts/screenshots.mjs` | Screenshot audit of every page at 390 x 844 and 1440 x 900, `LOCALE=de` for German; flags overflow, raw i18n keys and console errors |

## Connecting a real AI provider

Pick one profile in `.env` (all three are laid out ready to uncomment in `.env.example`).

| Profile | Environment | Unlocks |
|---|---|---|
| **A. FreeLLMAPI** (default) | `AI_BASE_URL=http://localhost:3001/v1`, `AI_API_KEY` if the gateway needs one, models `auto` | Vision, text, text-to-image. **No image editing**, so try-on and hairstyle previews say so honestly |
| **B. OpenAI or any OpenAI-compatible host** | `AI_BASE_URL=https://api.openai.com/v1`, `AI_API_KEY`, `AI_VISION_MODEL=gpt-4o`, `AI_TEXT_MODEL`, `AI_IMAGE_EDIT_MODEL=gpt-image-1` (`/images/edits`). OpenRouter-style hosts: `AI_IMAGE_EDIT_MODE=chat-modalities` | Everything, including try-on and hair previews |
| **C. Gemini native** | `AI_PROVIDER=gemini-native`, `GEMINI_API_KEY`, `GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL` | Everything, from one key (`generateContent` with inline images and image output) |

The **Status page** (`/status`, `GET /api/status`) live-probes the configured provider for vision, text, image generation, image editing and face landmarks, and shows what works, what needs integration (with the exact variables) and what is unavailable. Feature pages gate on the same report.

> **Honest scope note.** The build sandbox had no AI API keys and no route to a keyed provider, so no real provider has ever been called. The three adapters are implemented against the documented REST shapes and verified against a scripted mock server that speaks those shapes (see the feature matrix). Expect to spend a little time on prompt and threshold tuning when you first point Chiaro at a real model.

## Feature matrix

Three tiers, assigned conservatively. "Verified" means an automated test in this repository exercises it and passes (see [Testing](#testing)).

### 1. Implemented and verified without any AI provider

| Area (SPEC section) | What exists |
|---|---|
| Accounts (3.1) | E-mail and password with scrypt (NFKC-normalised), 18+ attestation at registration, HttpOnly SameSite=Lax session cookie (Secure in production), CSRF token plus strict Origin check on every state-changing request, login and registration limits per IP and per (account, IP) pair plus a per-account ceiling so a rotating-IP guesser still hits a wall, a separate strict limiter for password change and account deletion (the re-authentication guesses), limiter tables capped at 20 000 keys, generic auth errors, password change, "log out everywhere", audit log of sensitive actions |
| Consent (3.1, 9) | Granular, versioned, timestamped and revocable biometric consent that names the AI provider host; the server rejects any photo upload before consent, and revoking consent blocks further use |
| Photo storage (3.1) | AES-256-GCM at rest, per-user data keys wrapped by `MASTER_KEY`, ciphertext only on disk, served only to the owner through authorised endpoints, other users get a 404, no static photo directory, no path traversal |
| Upload hardening (3.1) | 12 MB cap, magic-byte sniffing plus a real `sharp` decode (disguised SVG, GIF and text files are refused), 36 megapixel decompression-bomb limit, auto-orient, re-encode, **all EXIF and GPS stripped**, thumbnails; a per-account quota on photo count and encrypted bytes (`MAX_PHOTOS_PER_USER` 1500, `MAX_STORAGE_MB_PER_USER` 2048) answers 403 `quota_exceeded` before anything is written, and deleting photos frees the space |
| Export and delete (3.1) | One-click zip: `data.json` holds **every table that has a `user_id` column** (cached AI results and job records included, plus a session list without ids or tokens) and every image. A test enumerates the schema, so a table added later cannot silently be left out. Hard delete removes the rows, the encrypted blobs and the account's own audit-log entries; the only trace is one anonymous `account_deleted` row with no user id and no IP. Export and delete are rate limited and delete asks for the password again. Single items can be removed as well: a face or full-body photo under Settings, "Your photos" (the hairstyle previews and try-ons made from it go with it; written analyses stay and show a "photo deleted" placeholder), a hairstyle preview from its dialog, and try-ons, check-ins and garments from their own screens, each taking its own images along |
| Photo quality gate (2) | Deterministic checks for resolution, blur (Laplacian variance) and exposure with specific retake guidance |
| Geometry grounding (2, 3.2) | In-browser MediaPipe Face Landmarker (WASM and model self-hosted, no CDN) feeds symmetry deviation (roll-compensated), facial thirds, eye-spacing ratio, canthal tilt, FWHR and jaw-to-cheek ratio, each labelled with its measurement limits; unit-tested on landmark fixtures; e2e asserts the stored geometry comes from MediaPipe. The numbers are computed in the user's browser and sent to the server, which cannot verify them: the prompts present them as "client-reported, trust the image where they disagree", and the free-text limit notes that travel with them are sanitised |
| Ensemble and noise-aware deltas (2, 3.9) | Median of independent samples, uncertainty widened by disagreement, deltas reported as "within measurement noise" or "likely change", non-comparable pairs suppressed |
| Outfit engine (3.6) | Deterministic and explainable: seven weighted dimensions (colour harmony on a hue wheel, contrast, formality distance, season, pattern mixing, silhouette, style fit) with a per-dimension explanation; same wardrobe and context always give the same ranking |
| Capsule gap analysis (3.6) | Missing essentials measured against a fixed capsule template per chosen aesthetic and climate (lifestyle and body profile are not inputs to it); the "outfits unlocked" number is computed by re-running the engine with the candidate item, never invented |
| Garment cut-outs (3.6) | Deterministic background removal (border-colour flood fill to a real alpha mask) and colour measurement on garment pixels only; every attribute is user-correctable and marked as user-edited. Without the AI a new garment keeps placeholder fit, pattern, formality and seasons, marked `source: default` with low confidence and a visible "please check" notice until the user corrects them |
| Identity lock, deterministic half (3.7) | Face, hair and background regions are restored pixel for pixel over the model output; SSIM, histogram and perceptual-hash thresholds decide verified, warning or withheld; bounded retry with feedback; verified with scripted edits that drift. The similarity is measured **after** restoration, so it guards the paste-back and its seams, not what the model did; the raw drift of the model output is displayed but deliberately not gated, and a change to the body outside the protected regions is caught only by the vision verdict (untested against real drift) |
| Instruments and wellbeing (3.5, 9) | RSES, PSS-4, Mini-SPIN, WHO-5 and IPAQ-short plus own sleep, drive and appearance-preoccupation checks, scored deterministically and cited by name; an elevated-risk rule or distress language in any free-text note (check-in, lifestyle, analysis and style-quiz notes) switches to **supportive mode** (numeric scores removed server-side, including the progress deltas and comparison, no comparison framing, hardmaxx hidden, crisis and professional-help resources for en and de) |
| Safety filters (9) | Hardmaxx items are kept to evidence-aware, professionally supervised options on the long horizon; DIY surgery, injections, unlicensed drugs, DIY orthodontics, unsafe fasting (30 hours or more, three days or more), ethnicity inference and demeaning words are filtered from model output, in English and German, including the photo-precheck notes and the verdict reasons of try-on and hair previews; garment colours and clothing words ("a black shirt", "ethnic print") are deliberately not flagged. The filter is rule-based and complements the prompt rules, so unusual phrasing can still slip through. Prompt-injection hygiene on user text (notes, garment names, quiz answers are wrapped as data); per-user per-minute rate and daily AI budget |
| Progress (3.9) | Check-ins with comparability assessment and server-side aligned crops, before/after slider and side by side, metric charts, habit streaks, completed-recommendation tracking, future dates refused |
| Status page (2, 3.10) | Live capability probe and per-feature gating, including the honest "not configured" instance (e2e runs one). Signed-out callers get a reduced view (no provider host, upstream error text, latency or environment names), and live probes are limited to signed-in users, 10 per 10 minutes each, so a stranger cannot spend the provider's quota |
| Keyboard and offline shell | `?` lists the shortcuts and `g` then a letter jumps to any page (never while typing or behind a dialog); the service worker caches the shell and hashed assets and never `/api` (asserted from the cache contents), and a dead network shows an explicit offline screen with automatic retry instead of a sign-in form |
| Product shell | English and German (missing-key runtime warning, zero raw keys in the audit), responsive from 390 px, 44 px touch targets (asserted), reduced-motion respected, installable PWA manifest, helmet CSP |

### 2. Implemented, verified only against the scripted mock AI

The code path is complete end to end and the wire formats match the documented provider REST shapes, but the answers in tests are scripted. Output quality and score calibration on a real model are unknown.

| Area | What is verified, and what is not |
|---|---|
| Face analysis (3.2) | Three independent vision passes, structured output with one repair retry, calibration anchors in the prompt, per-feature scores with uncertainty and evidence, changeable-versus-genetic classification with evidence level, `not_assessable` handling. A free-text note is screened for distress before it is used. Real model behaviour not exercised |
| Roadmap (3.3) | Three horizons, cost range with currency, impact with uncertainty, evidence level, safety notes, status tracking, printable HTML export. The safety rules are enforced by the deterministic filter, which is tested without AI. Items copied over from the lifestyle check were never estimated by anyone, so they are stored and shown as "not rated" instead of with an invented cost, effort or impact |
| Grooming and hair previews (3.4) | Plan and illustrations; realistic previews run `imageEdit` plus the identity lock |
| Garment attributes (3.6) | Vision extraction of category, colours, pattern, fabric, formality, season; body-profile notes; AI critique of ranked outfits |
| Virtual try-on (3.7) | Pipeline, retry, vision verdict (`identityPreserved`, `bodyUnaltered`, `garmentFidelity`), gallery, favourites. The mock can be told to drift to prove the lock catches it |
| Style profile (3.8) | Aesthetic fit scores, palette, silhouette rules, signature formulas, wear and avoid lists, lookbook collections |
| Lifestyle recommendations (3.5) | AI-written plan that links into the roadmap |
| Provider adapters | `openai-compatible` (chat with `image_url` parts, `/images/generations`, `/images/edits` multipart, chat-completions image output) and `gemini-native` (`generateContent`, key in `x-goog-api-key`) against the mock servers' recorded shapes |

### 3. Needs integration, or not built

- **A real provider.** Set the variables above. With FreeLLMAPI alone, image editing (try-on, hair previews) is unavailable by design of that gateway.
- **Real faces.** The landmark model ran on synthetic faces only; identity-lock thresholds (`shared/lock.ts`) were tuned on synthetic images and should be re-tuned on real photographs, especially profile and 45-degree views.
- **Not built:** password reset and e-mail verification (no mail infrastructure), multi-factor authentication, an offline write queue.

## How it works

```
Browser  React 19, Vite, Tailwind 4, react-router
  MediaPipe Face Landmarker (WASM, runs in the browser) ── measured geometry ──┐
  Studio  Face  Roadmap  Grooming  Wardrobe  Try-on  Lookbook  Progress        │
  Lifestyle  Style  Status  Settings                                            │
        │ same-origin /api: JSON and multipart, session cookie + CSRF header    │
        ▼                                                                       ▼
Express 5   helmet CSP, Origin and CSRF guard, rate limits, zod on every body
  routes/    one router per feature
  photos/    sharp pipeline, quality gate, encrypted blob store (AES-256-GCM)
  engine/    outfit, gap, align, aggregate, identityLock, tryonPipeline, cutout   (deterministic, no AI)
  ai/        gateway ──► openai-compatible | gemini-native | mock ──► HTTP to the provider
SQLite (better-sqlite3, forward-only SQL migrations)      DATA_DIR/blobs/<aa>/<ref>.enc
```

- **One AI gateway.** No feature code talks to a vendor. `vision`, `text`, `imageEdit`, `imageGenerate` and `capabilities` sit behind one interface. Every structured call is validated with zod, repaired once with the validation error, then surfaces a typed, user-readable error. Results are cached by content hash, images are downscaled to 1280 px before leaving the server, calls are rate limited per user and capped by a daily budget, and long jobs run asynchronously with status polling and a clear "interrupted by restart" failure.
- **No fake output.** The canned answers live in `test/mock-ai` and nowhere in the server bundle. `AI_PROVIDER=mock` simply points the same OpenAI-compatible adapter at that server and raises a permanent banner.
- **Measured facts first.** Landmark geometry is computed deterministically and handed to the vision model as facts it must reconcile with what it sees. Score-bearing analyses run three independent samples; the median is the score and the spread is the uncertainty.
- **Identity lock.** Try-on and hair previews never trust the model with the face. Protected regions are restored from the original, similarity is measured on them, a second vision call returns a structured verdict, failures are retried with feedback a bounded number of times, and the user then sees either a verified result, a warned result or nothing, never a silently altered body.
- **Supportive mode** is enforced in the API, not only in the UI: scores are stripped from responses (`scoresHidden`), so a client cannot display what the server withholds.
- **Data model.** 24 tables in two forward-only migrations (`server/migrations`): users, sessions, consents, photos, AI jobs, cache and usage, audit log, analyses, roadmap, grooming, hair previews, lifestyle, wardrobe, body and style profiles, outfits, try-on jobs, lookbook collections, progress entries and metrics.

## Security, privacy and safety

Mapped to SPEC section 9 and 3.1.

- **Adults only.** Registration is refused without the 18+ attestation, and every scoring, roadmap, grooming and try-on endpoint additionally requires it (`requireAdult`), so an unattested account would receive neither hardmaxx content nor attractiveness scoring.
- **Biometric consent.** Granular, versioned, revocable, before the first upload; states what is collected, why, the AI provider host that receives images, retention, and how to export or delete. No analytics, trackers or third-party requests; no model-training claims.
- **Encryption.** Per-user AES-256-GCM data keys wrapped by `MASTER_KEY` (required in production, at least 24 characters or 64 hex); authenticated encryption with AAD; ciphertext only on disk.
- **Abuse and storage limits.** Separate in-memory limiters for login (per IP, per account and IP, per account), registration, re-authentication (password change, account deletion), export and status probes; the tables are bounded (least recently used first, 20 000 keys) so a flood of fresh keys cannot exhaust memory. A per-account upload quota stops one account from filling the disk. The limiters live in one process; behind several nodes they would need a shared store. In production the server trusts exactly one proxy hop for the client address, so run it behind your TLS terminator; exposed directly to the internet, a forged `X-Forwarded-For` header would defeat the per-IP limits.
- **Web security.** helmet with a strict CSP (`default-src 'self'`, `frame-ancestors 'none'`), Permissions-Policy, `x-powered-by` off, same-origin API (no CORS), HttpOnly SameSite=Lax cookie, CSRF header plus Origin check, generic auth errors, scrypt, rate limits on auth and AI endpoints, no secrets in logs or in the client bundle (the e2e suite scans the built bundle), the Gemini key travels in a header and never in a URL.
- **Wellbeing.** Optional screening, never framed as a diagnosis; scores are always "photo-based estimates"; blunt but never demeaning language; supportive mode on elevated risk or distress, with crisis resources for the user's locale.
- **Dependencies.** `npm audit` reports 0 vulnerabilities, with and without `--omit=dev` (sharp 0.35.6 fixes the libvips advisory; vitest 5 fixes the tinypool and mocker advisories).

## Testing

```bash
npm run typecheck      # server, client, e2e: strict, no errors
npm test               # 77 tests in 5 files
npm run build
npm run test:e2e       # 32 Playwright tests
```

Browsers: the e2e suite uses Playwright's Chromium. Where the bundled build is not installed it falls back to any Chromium found under `PLAYWRIGHT_BROWSERS_PATH`, `/opt/pw-browsers` or `~/.cache/ms-playwright`, or to `CHROMIUM_PATH`; on a normal machine run `npx playwright install chromium` once.

| Suite | Covers |
|---|---|
| `test/core.test.ts` (19) | Migrations, AES-GCM round trip with tamper and AAD detection, registration and hardened cookie, generic errors and login rate limits, CSRF and cross-origin refusal, logout-all, consent gate, upload hardening and EXIF stripping, quality gate, owner-only access, ciphertext on disk, `MASTER_KEY` rules, export of every table with a `user_id` column (enumerated from the schema) and hard delete including audit-log entries, placeholder garment attributes without the AI, re-authentication limiter for password change and delete, photo quota, bounded limiter memory |
| `test/ai-gateway.test.ts` (18) | Structured-output repair and typed failure, content-hash cache, sample aggregation, daily budget, "not configured" instead of fake output (including the first-run hint when nothing listens on the default address), Gemini adapter against its REST shape, capability probe, public and signed-in status views and the probe limit, safety filters in English and German with benign negatives, distress detection, prompt-injection hygiene |
| `test/geometry.test.ts` (6) | Landmark geometry, roll compensation, ensemble median and uncertainty, noise-aware deltas, comparability flags |
| `test/features.test.ts` (29) | Analysis job, roadmap safety rules and "not rated" lifestyle items, instruments and supportive mode (including the progress deltas), wardrobe cut-outs and corrections, outfit determinism, capsule gaps, try-on identity lock including drift on every attempt and recovery after one, grooming, body profile, saved critiques, progress comparability, deleting a single photo (the previews and try-ons made from it go with it, written results stay, images that belong to an item refuse with `409`, strangers get `404`), export and delete over every feature table, counted per account |
| `test/prompt-hygiene.test.ts` (5) | What actually reaches the model: client-reported measurements are labelled as unverified and neutralised, garment names and quiz notes travel as quoted data, distress screening on analysis and style-quiz notes |
| `e2e/*.spec.ts` (32) | The full journey through the real UI (register, consent, upload, MediaPipe geometry, analysis, roadmap, grooming, wardrobe, outfit, try-on, lookbook, progress, lifestyle, style, export, delete); the photo manager in Settings, the analysis history and deleting a hairstyle preview; authorisation between users, CSRF, headers and bundle secret scan; the "not configured" instance; phone layout, touch targets and German locale; wellbeing flows; keyboard shortcuts and the offline shell |

## Engineering report

### Verification performed

Every command below was run on the final tree in this folder, after the last code change, and passed.

| Check | Result |
|---|---|
| `npm run typecheck` (server, client and e2e projects, all strict) | clean |
| `npm test` (Vitest 5, real SQLite, in-process mock AI) | 77 passed in 5 files |
| `npm run build` | succeeds; main bundle 364 kB (119 kB gzip), the face-model code is split into its own chunk |
| `npm run test:e2e` (Playwright, production build, three servers) | 32 passed, 1.8 minutes |
| `npm audit` | 0 vulnerabilities |
| Screenshot audit: every page at 390 x 844 and 1440 x 900, English and German | clean on the final tree (52 page views): no horizontal overflow, clipped text, raw i18n key, console error or failed request |
| HawkScan (dynamic security scan) | **not run**: the environment had no `HAWK_API_KEY`, so the scan cannot start |

### Decisions worth knowing about

- **The mock AI is a test double, not a code path.** With nothing configured the server calls the default FreeLLMAPI address and, when that is unreachable, answers with a typed `not_configured` error that the UI turns into an explanatory card; a remote host without a key counts as not configured too. One e2e run uses an instance pointed at an unreachable provider and asserts that nothing is invented.
- **Identity lock is deterministic first, model second.** Face, hair and background are pasted back from the original and measured; the vision verdict is an additional check, not the guarantee. Results are labelled verified, warned or withheld, and retry feedback carries the failed metric back into the prompt.
- **Supportive mode lives in the API.** Presenting an analysis removes its scores (`scoresHidden`) before it leaves the server, and distress language is screened in the check-in note and the lifestyle note as well as in the instruments.
- **Measurement noise is a first-class value.** A delta is called a likely change only when it exceeds the combined uncertainty of both measurements, and pairs that are not comparable (pose, distance, lighting, filter) are not compared at all.
- **Outfit scores are explainable, and purchases are counted, not guessed.** The model may critique and re-rank, but the number of outfits a new item unlocks is recomputed by the engine.
- **`.env` without a dependency.** The server loads `./.env` with Node's built-in parser; real environment variables win.
- **Dependencies were kept current for the audit.** sharp moved to 0.35.6 for a libvips advisory and vitest to 5.x for tinypool and mocker advisories; both upgrades were re-verified by the full suites.

### Defects found while verifying, and fixed

| Found by | Defect | Fix |
|---|---|---|
| Screenshot audit | Garment cut-outs did not carry a correct alpha mask | The mask is applied to the encoded cut-out and colour is measured on garment pixels only; a test asserts both |
| Core test | The single-page-app fallback answered `/blobs/<ref>.enc` with the HTML shell | File-like paths skip the fallback and end in a 404 |
| Review against SPEC 9 | Distress wording in a progress note did not trigger supportive mode | Both free-text inputs use the same screening, and the UI shows crisis resources |
| `npm audit` | sharp advisory (high); vitest advisories (critical, dev only) | Upgraded to sharp 0.35.6 and vitest 5.1.2 |
| Upload review | Type sniffing relied on the decoder alone | Explicit magic-byte allow-list before decoding |
| Screenshot audit | Thumbnails cropped away the head, wellbeing cards misaligned, tab labels cramped, one German label overflowed | Top-anchored crops, grid alignment, tab spacing, shorter German copy |
| E2E | Console noise from the landmark runtime counted as an error | Info-level runtime lines are filtered; real errors still fail the test |
| Independent review (judge) | The export missed AI jobs, AI cache and sessions, and the audit log kept the user's id and IP after "delete" | The export lists every table with a `user_id` column (a test derives the list from the schema); delete also removes the account's audit entries |
| Independent review (judge) | Roadmap items copied from the lifestyle check carried an invented cost, effort and impact | Stored and shown as "not rated" |
| Independent review (judge) | A fresh install without a gateway showed a bare error instead of the "not configured" card | A refused connection to a local address is `not_configured`, with the exact variables to set |
| Independent review (judge) | The prompt called browser-reported landmarks "computed deterministically" | The prompt says they are reported by the browser and unverified; free-text limit notes are sanitised |
| Independent review (judge) | Two tests asserted nothing useful; a saved critique was truncated JSON; AI-off garment defaults were labelled "manual" | Real assertions; critiques stored whole against a schema; defaults labelled `default` with a visible notice |
| Independent review (security) | Any signed-in user could loop deep status probes and burn provider quota; anonymous callers saw provider error text | Probes need a session and are limited per user; the signed-out view is reduced |
| Independent review (security) | Supportive mode still returned progress deltas | Withheld server-side, with a test that proves the comparison exists otherwise |
| Independent review (security) | The safety filter was English-only; precheck notes and try-on or hair verdict reasons were never filtered | English and German patterns, descent and demonym phrasings, everything model-written goes through the filter |
| Independent review (security) | No per-account storage cap | Photo-count and byte quota, refused before anything is written |
| Independent review (security) | Login counters ticked before the password check, re-authentication used the loose limiter, limiter tables were unbounded | Budgets per IP, per (account, IP) and per account, a strict limiter for re-authentication, bounded tables |
| Independent review (security) | Analysis and style-quiz notes were never screened for distress; garment names and quiz notes went into prompts raw | Screened like the other notes; wrapped as quoted data with a length cap, asserted by prompt-capture tests |
| Independent review (judge) | Deleting one photo or one hairstyle preview and reading earlier analyses had no screen, and the photo route removed only the file, leaving previews and try-ons made from it behind | Settings lists the face and full-body photos with a delete button; deleting one also removes the previews and try-ons made from it (analyses and numbers stay, with a "photo deleted" placeholder); an image that belongs to a garment, check-in, try-on or preview is refused with `409`; the preview dialog has a delete button; the Face page lists earlier analyses. Tests at API and UI level |
| Final run | After the first analysis of a session the "Run analysis" button stayed disabled until a reload, because the photo list was never refreshed | The list is reloaded after every run; the history flow is an e2e test |
| Final run | The try-on test sat on the lock threshold (head SSIM 0.931 to 0.934 against 0.93 on the synthetic fixture) and failed once in about twenty runs; the account-deletion test counted whole tables, so any other account in the same database broke it | The fixture's film grain was lowered (blur gate still far from its limit) so the no-drift result measures about 0.95 and the test asserts a 0.01 margin; the deletion test counts rows per account |

## Design notes

- **Direction.** A cinematic personal stylist: graphite-to-black surfaces with grain and vignette, never rainbow gradients; silver-grey UI with one champagne highlight; large photographic compositions (before and after, try-on, lookbook) lead every screen. Geist for interface text and Instrument Serif for display, both self-hosted.
- **Motion** is cross-fades and a before/after reveal, all disabled under `prefers-reduced-motion`.
- **Mobile first** at 390 x 844: bottom navigation with a "More" sheet and large touch targets; desktop at 1440 x 900 with a sticky top navigation.
- **Localisation.** English and German; AI-written content is stored in the language it was generated in.

## Known gaps and what was not verified

1. **No real AI provider has been called**; see the scope note above. Analysis wording, score calibration, garment-attribute accuracy, edit fidelity and the reliability of the vision verdict are unmeasured, and prompts and thresholds need a first tuning pass on real models.
2. **Real faces.** Landmarks were detected on synthetic faces only. The identity-lock thresholds in `shared/lock.ts` (head SSIM 0.93, head histogram distance 0.12, perceptual-hash distance 10, background SSIM 0.7) were set against synthetic images, and the synthetic try-on fixture clears the head threshold by only about 0.02.
3. **Landmarks come from the user's browser.** The server checks their shape and range and says "unverified" in every prompt, but cannot recompute them from the image.
4. **Identity lock beyond the pasted-back regions.** Face, hair and background are restored deterministically. Body and garment changes elsewhere in the picture are judged only by the model's vision verdict, which was only ever exercised against the scripted mock. The similarity thresholds are measured on the restored image, so they guard the seams; the raw drift of the model output is shown to the user, not gated.
5. The safety output filter (hardmaxx, ethnicity guesses, demeaning words, unsafe fasting; English and German) is rule-based; it complements the prompt rules and can miss unusual phrasing.
6. Garment cut-outs assume a plain background (flood fill from the border colour); busy backgrounds need manual correction of attributes. The capsule gap analysis uses a fixed template per aesthetic and climate.
7. **Deleting one photo is narrower than deleting the account.** It removes the photo and what was made from it (previews, try-ons, their files and lookbook entries). Written results stay on purpose: analyses and the body profile are the user's history and show a "photo deleted" placeholder. Cached model answers (`ai_cache`, keyed by a hash of the content and kept per account) are not purged for a single photo; they are in the export and go with the account. Only the photo route has an automated authorisation test; the other delete routes were found owner-scoped in review.
8. **Supportive mode is one click to leave** (Settings) by design; every change is audit-logged, and an elevated screening or distress language switches it on again. The account export contains the raw stored data, scores included, even in supportive mode: it is the user's own data and an explicit download.
9. Single node by design: SQLite, in-memory rate limiters (bounded, but per process), in-process job runner (a restart fails running jobs with a clear message), one trusted proxy hop in production. No load test.
10. No password reset, e-mail verification or multi-factor authentication.
11. Offline support is a cached shell with an explicit offline screen; there is no offline write queue. Playwright's offline emulation cannot show whether the shell came from the cache or the network, so the test asserts the cache contents instead.
12. Only Chromium was run (MediaPipe CPU delegate); Firefox and Safari are untested.
13. Accessibility was checked structurally (labels, roles, focus order, touch targets, reduced motion) but not with a screen reader, and contrast was judged by eye on the screenshots rather than measured for every state.
14. **HawkScan was not run** (no `HAWK_API_KEY` in the build environment).

## Repository layout

```
client/      React app (src/pages, src/components, src/lib, src/locales/{en,de}); public/ holds the PWA files and the vendored face model
server/      Express app: routes/, ai/ (gateway + providers), engine/ (deterministic), photos/, migrations/
shared/      Types and pure logic used by both sides: geometry, instruments, identity-lock thresholds, zod schemas
test/        Vitest suites, a harness, the scripted mock AI (test/mock-ai) and synthetic image generators
e2e/         Playwright specs
scripts/     demo, seed-demo, screenshots, dev runner, asset copy, model fetch
docs/        screenshots
SPEC.md, RUBRIC.md   the brief this implementation answers; the engineering report is the README section of that name
```
