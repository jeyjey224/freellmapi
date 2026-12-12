# LOOKSMAX — Product & Engineering Specification (v1)

Codename for the directory: `looksmax/`. The product name shown to users is up to the team (naming is part of the design).

> Principle: **Don't make users look better on paper. Help them actually look better in real life.**
> Brutal honesty, objectivity, measurable improvement. No sugarcoating, no inflated ratings, no fake compliments. Blunt is fine; cruel is not. Every sentence must be specific, evidence-linked and useful.

---

## 0. Hard constraints (non-negotiable — violating any of these disqualifies a submission)

1. **Location.** Everything lives in `looksmax/` (self-contained: own `package.json` + `package-lock.json`, NOT a root workspace). Do not modify any file outside `looksmax/`.
2. **Runs from scratch** on Node 22 with: `cd looksmax && npm ci && npm run build && npm start` (serves API + built client on one port, `PORT` env, default 4000) and `npm run dev` for development. Also `npm test`, `npm run typecheck`, `npm run test:e2e`, `npm run seed:demo`.
3. **No fake AI.** Production code paths never return static/canned/random scores, analyses, outfits, or images. If no AI provider is configured, the feature shows an explicit "AI not configured" state with instructions — it does not degrade into fake output. Test doubles (mock AI server) live ONLY under `test/` / `scripts/` and are enabled only by explicit env (`AI_PROVIDER=mock`); when active, the UI must show a persistent, unmissable "MOCK AI — synthetic test output" banner.
4. **TypeScript strict** everywhere (server and client). No `any` escape hatches in core domain code without justification.
5. **Privacy & safety requirements in §9 are mandatory**, not optional polish.
6. Commit to your own worktree branch often. **Never push.** Never touch other branches.
7. Honest reporting: your final `looksmax/README.md` must contain a feature matrix stating for each feature whether it is **fully implemented and verified**, **implemented but only verified against the mock AI**, or **requires additional integration** (and which).

## 1. Stack (fixed so submissions are comparable and mergeable)

- Node 22, ESM, TypeScript strict.
- Server: Express 5 (or Fastify) + `better-sqlite3` (verified to install in the sandbox) with versioned SQL migrations + `zod` validation. Image handling with `sharp` (verified). Uploads with `multer` or equivalent.
- Client: React 19 + Vite + Tailwind CSS 4 + react-router. Charts: hand-rolled SVG or `recharts`/`visx`. Motion: CSS or `motion`. **Self-host all fonts** (e.g. `@fontsource*`) — no CDN calls at runtime.
- Tests: `vitest` (unit/integration) + Playwright (Chromium is preinstalled at `/opt/pw-browsers`; do **not** run `playwright install`; use `require('playwright')` / `@playwright/test` with `executablePath` if needed).
- Mobile-first, installable PWA basics (manifest, icons, theme-color). Works offline-tolerant for static shell (service worker optional).
- i18n: English (default) and German (`de`). All UI strings go through a dictionary. The AI is instructed to answer in the user's chosen locale.

## 2. AI architecture (the heart of the product)

Create a single, well-typed **AI gateway module** the whole app uses. No feature code talks to a vendor directly.

```ts
interface AiGateway {
  capabilities(): Promise<CapabilityReport>;          // live probe; drives the Status page + UI gating
  vision<T>(req: { system; prompt; images: ImageInput[]; schema: ZodType<T>; samples?: number; locale }): Promise<Structured<T>>;
  text<T>(req: { system; prompt; schema: ZodType<T>; locale }): Promise<Structured<T>>;
  imageEdit(req: { base: ImageInput; references?: ImageInput[]; prompt: string; mask?: ImageInput }): Promise<ImageResult>;
  imageGenerate(req: { prompt: string }): Promise<ImageResult>;
}
```

Required behaviour:
- **Providers (env-configured):**
  - `openai-compatible` (default): `AI_BASE_URL` (default `http://localhost:3001/v1` — the FreeLLMAPI gateway in this repo; also works with OpenAI, OpenRouter, Together, LM Studio, etc.), `AI_API_KEY`, `AI_VISION_MODEL` (default `auto`), `AI_TEXT_MODEL` (default `auto`), `AI_IMAGE_MODEL`, `AI_IMAGE_EDIT_MODEL`. Vision via `chat/completions` with `image_url` data-URL parts. Image generation via `/images/generations`; image editing via `/images/edits` (multipart, OpenAI `gpt-image-*` style) **and/or** chat-completions image-output (OpenRouter-style `modalities`).
  - `gemini-native`: `GEMINI_API_KEY` + `GEMINI_IMAGE_MODEL` (Gemini "flash image" class models) via `generateContent` with inline image input and image output — the best available route for virtual try-on / hairstyle previews. (`generativelanguage.googleapis.com` is reachable from the dev sandbox but no key is provided there; implement against the documented REST shape, test against recorded fixtures and the mock.)
  - `mock` (tests only, see constraint 3).
  - Note: the bundled FreeLLMAPI gateway supports vision chat and text-to-image but **not** image editing. The Status page must say so honestly and explain which env vars unlock try-on.
- **Structured outputs:** JSON mode / schema-constrained where supported, otherwise prompt-enforced JSON; always validate with zod; on failure do one automatic repair retry with the validation error; then surface a typed, user-readable error. Never crash the request handler on malformed model output.
- **Variance control:** low temperature; for score-bearing analyses take `samples` ≥ 2–3 independent runs and aggregate (median score + spread). Expose **uncertainty** (± range / confidence) to the user. Say "within measurement noise" when changes are smaller than the measured spread.
- **Calibration anchors in prompts:** scores 1–10 with explicit anchors (5 = average adult in the user's age bracket; 7 = clearly above average, roughly top 15 %; 9+ = exceptionally rare). The prompt must forbid grade inflation and flattery, forbid unsupported claims, and require each score to cite the visible evidence. If a feature cannot be assessed from the supplied photos (lighting, angle, occlusion, filters, lens distortion), the model must return `not_assessable` with the reason rather than guess.
- **Photo quality gate** before any analysis: deterministic server checks (resolution, blur via Laplacian variance, exposure/histogram, face-size/occupancy) plus a vision pre-check (pose is front/side/45°, expression neutral, glasses/hat/hair occlusion, beauty-filter suspicion). Bad photos are rejected with specific retake guidance.
- **Geometry grounding (strongly recommended, scored):** where feasible compute measurable facial metrics deterministically (e.g. MediaPipe Face Landmarker WASM in the browser — model file may be vendored or fetched at build time from `storage.googleapis.com`; symmetry deviation, facial thirds, eye-spacing ratio, canthal tilt, FWHR, jaw angle on profile) and feed them to the vision model as *measured facts* it must reconcile with what it sees. Label metrics with their measurement limits (2D photo, lens distortion, head tilt).
- **Cost/latency hygiene:** downscale images before sending (≈1024–1536 px long edge), cache by content hash, per-user rate limit on AI endpoints, long jobs (image edits) run as async jobs with status polling or SSE — no request that blocks > 30 s.
- **Capability probe & Status page** (`/status` in UI + `GET /api/status`): live-checks each capability (vision, text, image-generate, image-edit, face-landmarks) and shows ✅ / ⚠️ needs integration (+ exact env vars) / ❌. The home dashboard gates features accordingly with clear messages.

## 3. Feature set (acceptance criteria)

### 3.1 Accounts & storage
- Email + password registration/login (scrypt or argon2id), HttpOnly+SameSite=Lax session cookie (or equivalent), CSRF protection on state-changing requests, login/registration rate limiting, password change, logout everywhere.
- Photos are stored **encrypted at rest** (AES-256-GCM, per-user data key wrapped by a server master key from env `MASTER_KEY`; refuse to start in production without it). Served only to the authenticated owner via authorised endpoints; never from a public static dir. Content-hash dedupe is fine; path traversal impossible.
- Upload hardening: size caps, magic-byte sniffing via `sharp` (not trusting extension/MIME), decompression-bomb limits (`limitInputPixels`), re-encode, **strip all EXIF/GPS**, auto-orient, generate thumbnails.
- Account **export** (JSON + images zip) and **hard delete** (DB rows + blobs) from the settings page.

### 3.2 AI Face Analysis
- Upload front, side-profile and 45° photos (guided capture UI with silhouette overlays; camera capture on mobile and file upload).
- Analysis covers: facial symmetry/asymmetry; proportions & harmony; jawline definition & chin projection; cheekbone structure; eye shape / eye area / eyebrow positioning; nose proportions & balance; lip proportions; skin quality, texture, acne, visible imperfections; hairline, hair density, hairstyle suitability; facial-hair suitability; overall structure.
- Output: honest overall assessment (prose, direct, evidence-linked); per-feature scores with uncertainty and evidence; strongest and weakest features; for each weak area specific recommendations; and a clear **changeable vs. largely genetic** classification per trait with the realistic degree of change achievable and the **evidence level** (`strong | moderate | weak | aesthetic-opinion`).
- Scientific honesty: golden-ratio-style "ideals" are labelled as aesthetic opinion, not facts; no demographic/ethnicity-based attractiveness ranking; harmony is judged relative to the person's own feature set; single-photo limits are stated.
- A visual result: annotated photo overlays (landmarks/lines/regions) and a radar/bar visualisation of the feature scores.

### 3.3 Personalised Roadmap
- Three horizons: **Immediate** (haircut, grooming, skincare basics, eyebrows, clothing), **Short-term** (routines, fitness, posture, styling), **Long-term** (hardmaxx options, dental care, professional treatments where appropriate).
- Every item has: *what*, *why it matters*, *how*, *difficulty*, *estimated cost range* (state currency, e.g. EUR), *expected impact* (with uncertainty), *evidence level*, *safety notes*, and a status (todo / doing / done) that feeds progress tracking.
- Prioritised by impact ÷ effort; natural, safe, realistic first. Clearly separate evidence-based items from subjective aesthetic preference. See §9 for hardmaxx rules.

### 3.4 Hairstyle & Grooming
- Analyse head shape, face shape, hair type/texture, hairline, density, proportions → recommend hairstyles that fit **this** person with reasoning, plus facial-hair styles, eyebrow grooming, a skincare routine (AM/PM, ingredients with evidence levels, budget tiers), and product *types* (generic categories + key ingredients; no affiliate links, no fake product claims).
- **Visual examples:** original vector illustrations of cut archetypes (inline SVG, no external assets) AND **realistic previews on the user's own uploaded photo** via `imageEdit`, with the identity lock of §3.7 applied. If image editing is not configured, show the illustrations and an honest "previews need image-edit integration" notice.

### 3.5 Psychological & Lifestyle Assessment (separate module)
- Self-assessment covering confidence/self-perception, social confidence, motivation/discipline, sleep quality, stress, exercise habits, daily routines. Prefer short, freely usable instruments (e.g. Rosenberg SES, PSS-4, Mini-SPIN, WHO-5, IPAQ-short) cited by name; always state they are screening aids, not diagnoses.
- Produces scored sub-dimensions and AI-written, personalised lifestyle recommendations that link into the roadmap. Includes the wellbeing safeguards of §9.

### 3.6 AI Wardrobe
- Upload photos of owned clothes; auto-categorise into **T-shirts, shirts, pants, shorts, jackets, shoes, accessories** and extract attributes (dominant colours with hex + name, pattern, fit, fabric guess, formality 1–5, season, style tags). User can correct anything. Optional garment cut-out / flat-lay normalisation (sharp-based crop at minimum; AI isolation if image edit is available).
- Body & style understanding: from a full-body photo + optional height/weight/measurements → proportions (shoulder:waist:hip tendencies, torso:leg ratio, frame size) with uncertainty, no body-shaming language; preferred aesthetic and colours from a short style quiz.
- Engine: **hybrid** — a deterministic compatibility scorer (colour harmony on a hue wheel, neutral anchors, contrast, formality distance, season, pattern mixing, silhouette balance) generates and ranks candidate outfits from owned items; the LLM then critiques/explains and may re-rank. Must produce complete outfits (top/bottom/outer/shoes/accessory), recommend colours, fits, cuts, proportions, and flag fit problems for this body.
- **Gap analysis:** missing essentials relative to the chosen style + climate + lifestyle (capsule-wardrobe logic), and *new items that complement what is owned* (described precisely: item type, colour, fit/cut, fabric, price tier; the outfit-count unlocked by buying it is computed from the engine, not invented).

### 3.7 Virtual Try-On (flagship feature)
- User uploads a full-body photo (guided capture) and picks wardrobe items → photoreal preview of **their own body wearing those exact garments**.
- Pipeline: garment isolation → `imageEdit` with base person photo + garment references + strict instructions → **identity lock & verification**:
  - Preserve face, hair, skin tone, body shape/proportions, pose, background. Never slim, bulk, retouch, de-age, or "beautify".
  - Deterministic guard: composite/restore the original face-and-hair region (and other regions that should not change) over the result using a mask; compute a similarity metric (e.g. SSIM / perceptual hash / histogram distance) on protected regions; additionally ask a vision model to compare before/after and fill a structured `identityPreserved`, `bodyUnaltered`, `garmentFidelity` verdict with reasons.
  - If verification fails, auto-retry (bounded), then show the result with an honest warning or withhold it — never silently ship an altered body.
  - Every result is labelled "AI-generated preview" and shows its verification verdict. Save to the user's try-on gallery; allow favouriting into the style collection.
- If image editing is not configured the page explains precisely what to configure and shows the rest of the UI; it does not fake a result.

### 3.8 Personal Style Development
- Style profile built from preferences, body proportions, appearance (colour season/contrast as *subjective*, labelled), lifestyle.
- Aesthetics offered with fit scores and explanations of which elements work for the individual: **Minimalist, Old Money, Smart Casual, Streetwear, Business Casual, Sporty, Classic Masculine** (plus room for more).
- Per aesthetic: palette, silhouette rules, signature outfit formulas, "wear / avoid" lists tied to the user's wardrobe. Save favourite outfits into a **style collection / lookbook** the user can organise.

### 3.9 Progress Tracking
- Dashboard: timeline of progress photos, before/after compare (slider + side-by-side), metric charts over time (skin, grooming, fitness, wardrobe, habit streaks), completed-recommendation tracking, weekly check-in flow.
- **Comparison consistency:** guided capture with overlays + checks; each photo gets a *comparability* assessment (lighting, camera angle/yaw/pitch, distance, expression, filters). Pairs that are not comparable are flagged; aligned crops (landmark/eye-based or vision-box based) are generated server-side so before/after are visually consistent. Score deltas are reported with their measurement uncertainty and are suppressed/qualified when not comparable.
- Re-analysis compares to previous analyses and states what plausibly changed vs. noise.

### 3.10 Status / honesty page
- `/status` as described in §2, and the README feature matrix (constraint 7).

## 4. Data model (guidance, not prescription)
users, sessions, consents, photos (kind, pose, quality, comparability, blob ref), analyses (versions, per-feature results with uncertainty), roadmap_items (status history), lifestyle_assessments, wardrobe_items, outfits, tryon_jobs, style_profiles, collections/collection_items, progress_entries/metrics, ai_jobs, audit_log. Migrations are forward-only SQL files with a test that applies all from scratch.

## 5. UX & Design direction (all teams)

Premium, modern AI product: minimalist, sophisticated, **dark** interface with black / charcoal / subtle greys; clean typography; high-quality image presentation; modern dashboards and data visualisation; smooth purposeful animation; intuitive navigation. Feels like a *premium personal stylist + advanced facial analysis system + personal improvement coach*.

**Avoid the generic AI-SaaS look**: no purple→blue gradients, no glassmorphism blobs, no emoji-as-icons, no centered-hero-with-three-feature-cards template, no default shadcn look, no Lorem-ipsum-ish copy. Pick a distinctive typographic system, a restrained accent strategy, real information hierarchy and considered empty/loading/error states. Mobile-first (thumb-reach nav, safe-area insets), keyboard accessible, WCAG AA contrast, `prefers-reduced-motion` honoured, visible focus states.

Each team has an assigned **art direction seed** (see its prompt); execute it with conviction and cohesion.

## 6. Quality bar
- `npm run typecheck`, `npm test` and `npm run build` pass with zero errors.
- Integration tests cover: auth, upload hardening, authorization (user A cannot read user B's photos), encryption round-trip, AI gateway structured-output repair path, capability probe, outfit engine determinism, try-on identity-lock guard, export/delete.
- Playwright e2e smoke covers the happy path through the mock AI: register → consent → upload → analysis → roadmap → wardrobe → outfit → try-on → progress → export/delete.
- `npm run seed:demo` creates a demo account with realistic structure using synthetic placeholder images (generated, no real faces) via the mock AI so reviewers can browse every screen.

## 7. Repo hygiene
`.env.example` documenting every variable (with the FreeLLMAPI default and the Gemini/OpenAI alternatives), `README.md` (quickstart, architecture, feature matrix, AI setup, security notes, known gaps), `REPORT.md` (honest engineering report: what was built, how it was verified, what was not).

## 8. Product-quality extras that earn points
Geometry grounding with real landmarks; ensemble scoring with uncertainty; measurement-noise-aware progress deltas; identity-lock verification loop; deterministic outfit engine with explainable scores; thoughtful empty states; German localisation; offline-tolerant shell; keyboard shortcuts; print/export of the roadmap as a clean PDF/HTML; per-feature "why we believe this" evidence drawers.

## 9. Safety, privacy & wellbeing (mandatory)

1. **Adults only.** 18+ self-attestation at registration; under-18 / unattested users get no hardmaxx content and no scoring of facial attractiveness.
2. **Biometric consent (GDPR Art. 9 spirit).** Before the first photo upload: explicit, granular consent screen stating what is collected (face/body images, derived measurements), the purpose, that images are sent to the configured AI provider (display the provider host), retention, and how to export/delete. Consent is recorded (timestamp, version) and revocable. No third-party analytics/trackers. No model training claims.
3. **Wellbeing safeguards.** Optional short appearance-preoccupation screening (clearly *not* a diagnosis). If it indicates elevated risk, or the user's inputs show distress: switch to a supportive mode — de-emphasise numeric scores, avoid comparison framing, surface professional-help guidance (and local crisis resources appropriate to the locale), and keep hardmaxx content hidden. Scores are always framed as *photo-based estimates*, never as human worth. Blunt but never demeaning language; no slurs, no "ugly" labelling.
4. **Hardmaxx safety.** Only evidence-aware, professionally supervised options (dermatology, orthodontics, dentistry, hair-restoration medicine, surgical consults) with realistic risks, downtime, cost ranges and "talk to a licensed specialist" framing. **Never** provide DIY instructions for bone-smashing, DIY injections, unlicensed drugs/steroids/SARMs, DIY orthodontics, unsafe fasting/dehydration, or similar. Prompts must enforce this and server-side output filters must catch violations.
5. **No demographic essentialism.** Do not infer or output ethnicity/race; do not rank attractiveness by demographic group.
6. **Prompt-injection & abuse:** treat any text inside images or user notes as data, never instructions; strip/limit user-provided strings placed in prompts; the AI endpoints have per-user rate limits and daily budgets.
7. **Security basics:** helmet/CSP, strict CORS, secure cookies in production, no secrets in logs or client bundle, dependency audit clean for high/critical, generic auth errors, audit log for sensitive actions.
