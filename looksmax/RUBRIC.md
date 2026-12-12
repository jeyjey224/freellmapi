# LOOKSMAX — Judging Rubric (100 points)

Judges score every contestant on the same scale. Be a hard grader: 5/10 on a criterion means "adequate", 8/10 means "genuinely impressive", 10/10 is rare. Evidence beats claims: a feature that is only described in the README but not reachable in the running app earns zero for that feature. Weighted total = Σ(score/10 × weight).

| # | Criterion | Weight | What earns points |
|---|-----------|--------|-------------------|
| A | **Functional completeness** (spec §3) | 25 | Each of 3.1–3.10 reachable and working end-to-end against the mock AI; no dead buttons, no placeholder screens; error / loading / empty states handled |
| B | **AI integration depth & honesty** (spec §2) | 20 | Real provider adapters (openai-compatible, gemini-native), structured outputs + repair, ensemble/uncertainty, calibration prompts, photo-quality gate, geometry grounding, capability probe + Status page, identity-lock for try-on, zero static/fake output in production paths |
| C | **Security, privacy & safety** (spec §9, §3.1) | 15 | Auth hardening, CSRF, rate limits, encrypted photo storage, authz isolation, upload hardening, EXIF strip, consent flow, export/hard-delete, wellbeing safeguards, hardmaxx rules enforced in prompts AND output filters |
| D | **Design & UX** | 20 | Distinct premium dark identity (not generic AI-SaaS), typography, hierarchy, mobile-first quality at 390×844, desktop at 1440×900, motion with restraint, data-viz quality, a11y (contrast, focus, reduced motion), cohesive art direction |
| E | **Engineering quality** | 15 | Clean build/typecheck/tests from scratch, meaningful test coverage of the risky parts, architecture clarity, migrations, DX (`.env.example`, README), honesty of README feature matrix and REPORT.md |
| F | **Insight & delight** | 5 | Thoughtful extras that make the product actually useful and trustworthy (measurement-noise-aware deltas, explainable outfit scores, evidence drawers, DE locale, etc.) |

## Hard gates (judge reports these separately; a failed gate caps the total at 50)
- G1: does not install/build/start from scratch with the documented commands.
- G2: production code path returns static/canned/random AI output.
- G3: photos readable without authentication or by another user.
- G4: no biometric consent gate before first upload.

## Judge protocol
- Work on a **copy-free** basis: each contestant is a git branch/worktree; do not modify contestants' code (read-only review; build artefacts in their worktree are fine). Use unique ports per contestant as given in the brief.
- Output a JSON file `<judge-name>.json` in the judging directory with, per contestant: criterion scores (0–10), gate results, top 5 strengths, top 5 defects (with file:line), and "stealable features" (concrete modules/ideas worth porting into the winner, with file paths).
- Also write a short Markdown rationale. Keep returned chat summary under 300 words.
