# AGENTS.md — KaryaLoop Engineering & Agent Instructions

> **Tagline:** "Speak once. Works offline. Syncs later."  
> **Event:** "India Runs on Voice" Hackathon (Scaler x Wispr Flow)  
> **Domain:** Voice-first, offline-first child growth entry prototype for Anganwadi workers in rural and tribal areas of Andhra Pradesh.

This document is the authoritative entry point for any developer or AI coding agent working on **KaryaLoop**. Read this alongside [.agents/rules/start-rules.md](./.agents/rules/start-rules.md) before modifying code or infrastructure.

---

## 1. Core Architectural Guardrails

1. **Synthetic Demo Records Allowed; Real Child Data Prohibited:**
   - KaryaLoop is a hackathon prototype, **not** a clinical tool. Synthetic/fictional demo child records (`isDemoData: true`) are explicitly allowed and expected for development, sample clips, testing, and demos.
   - Real children's personal data (PII) or real clinical/health records MUST NEVER be entered, stored, committed, or demonstrated.
   - Make **no** medical diagnosis, clinical classification, WHO Z-score calculation, or medical claims. M7 screening alerts must remain explicitly labeled `DEMO ONLY — NOT FOR CLINICAL USE` using purely synthetic placeholder rules; authoritative WHO Child Growth Standards remain unimplemented.
2. **Offline Guarantees vs. Connectivity & Speech Reality:**
   - **100% Offline Core:** Once loaded (and cached via PWA in M9), entry, rule-based parsing, sample clip playback/population, read-back/tap confirmation, local Dexie/IndexedDB saving, search, print, and CSV export MUST work without internet or backend access.
   - **Separate Three Signals:** Never conflate browser network status (`navigator.onLine` advisory hint), backend readiness (`GET /api/health` reachability), and sync success (`POST /api/sync` per-record acknowledgement). `/api/health` proves backend reachability only—**never** public internet access.
   - **Speech Reality:** Never pretend browser `SpeechRecognition` works offline when it relies on cloud ASR, never feed audio files into `SpeechRecognition`, and always keep playable sample voice clips (with direct transcript populate buttons) and typed fallback accessible.
3. **Confirmation-Before-Save, Storage Honesty & No-Guess Parsing:**
   - **Never auto-assign ambiguous, unlabeled measurement numbers.** Flag them in review and require the worker to assign/correct missing fields.
   - **Enforce confirmation before save:** Validate all required fields → read back → obtain explicit confirmation (`Avunu`/`Kaadu`/`Haan`/`Nahi`/`Yes`/`No` or tap Confirm) → save **exactly one** local Dexie record (prevent duplicate saves).
   - **Never claim saved if IndexedDB fails:** Surface storage errors explicitly and preserve draft inputs.
4. **Zero-Config Startup (`3000:3000`):**
   - `docker compose up --build` must start the entire application (Vite-built React SPA + Node/Express backend) in a single container mapped to `3000:3000`.
   - `http://localhost:3000` must serve the main KaryaLoop application UI.
   - Startup must succeed with **no `.env` file** and **no API keys**. Optional API-dependent features (optional LLM extraction) must display `"key not set"` when credentials are missing.

---

## 2. Scope Boundaries

### MUST BUILD
- Mobile-first child growth entry screen (`childName`, `ageMonths` via `ageInputValue`/`ageInputUnit`, `weightKg`, `heightCm`).
- Transcript input and multilingual rule-based parser (Telugu, Hindi, English) with strict no-guess handling for unlabeled numbers.
- Browser Web Speech API (`SpeechRecognition`) microphone input.
- Sample voice clips (playable audio + matching transcript + direct populate button) and typed fallback.
- Spoken read-back (`speechSynthesis`) and strict confirmation-before-save loop (`Avunu`, `Kaadu`, `Haan`, `Nahi`, `Yes`, `No` + Unicode equivalents + UI tap buttons) with duplicate-save guard.
- Dexie + IndexedDB offline storage (`KaryaLoopDB`) with explicit failure handling.
- Separated status indicators: browser network hint, backend sync server readiness (`GET /api/health`), and pending sync queue state.
- Pending sync queue and manual sync (+ auto-sync when backend is reachable).
- Node/Express `POST /api/sync` (JSON-file persistence backed by Docker volume, strict schema validation, partial-batch results, idempotent UUID upserts, `STALE_RECORD` protection) and `GET /api/health`.
- Clearly labeled `DEMO ONLY` screening alert (synthetic UI rules only, no WHO claims).
- Searchable records, printable register (`@media print`), and UTF-8 BOM CSV export (with explicit age columns and formula-injection escaping).

### SHOULD BUILD
- Telugu / Hindi / English interface labels (i18n switcher).
- Summary strip (total records, pending sync count, demo-alert count).
- Optional server-side LLM extraction (`POST /api/extract`) with automatic rule-based fallback and `"key not set"` indicator when unconfigured.
- PWA manifest and Service Worker (strictly excluding `/api/*` from caching via `NetworkOnly`).

### DO NOT BUILD
- Login, authentication, user accounts, or role management.
- Real patient data storage or PII collection.
- Poshan Tracker integration or external government APIs.
- Attendance tracking, ration distribution, or unrelated Anganwadi modules.
- Complex analytics dashboards, multi-tenant sync conflict UIs, or external managed databases.

---

## 3. Tech Stack & Repository Layout

- **Frontend:** React, TypeScript, Vite (static production output served by Express).
- **Backend:** Node.js + Express in the same container (`POST /api/sync`, `GET /api/health`, `GET /api/records`, optional `POST /api/extract`).
- **Client Storage:** Dexie + IndexedDB.
- **Server Persistence (M6):** Atomic JSON-file store inside a Docker volume (idempotent upserts by UUID `id` + timestamp-based stale protection).
- **Voice:** Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) and `window.speechSynthesis`.
- **Testing:** Vitest (unit tests for parser, compound numbers, confirmation, state helpers, CSV escaping, API/sync contract tests).
- **Containerization:** `Dockerfile` + `docker-compose.yml` (`3000:3000`).

---

## 4. Milestone Build Order (`M0`–`M10`)

Build strictly in milestone order and verify before advancing:

| Milestone | Scope | Primary Verification Gate |
|---|---|---|
| **M0** | Docker + Express static serving + placeholder main screen + `/api/health` | `docker compose up --build` → `localhost:3000` loads UI without `.env` |
| **M1** | Mobile-first entry form + typed-transcript-to-review state pipeline | TypeScript check + interactive form/text state flow |
| **M2** | Multilingual rule-based parser (strict no-guess + compound numbers) + Vitest tests | `npx vitest run` passes `te`/`hi`/`en`, compound number & ambiguity tests |
| **M3** | Web Speech API mic + sample clips (audio + populate button) + typed fallback | Mic fallback & sample clip population verified in UI |
| **M4** | Spoken read-back (`speechSynthesis`) + strict confirmation-before-save loop | Half-duplex gating, TTS timeout fallback, duplicate-save guard & keyword tests pass |
| **M5** | Dexie + IndexedDB storage (with error honesty) + separated network/backend status | Confirmed records persist offline; storage errors fail honestly without claiming saved |
| **M6** | Sync queue + Express `/api/sync` (partial batches, strict validation, `STALE_RECORD`) | Idempotent & stale-safe batch sync survives container restart |
| **M7** | Explicitly synthetic `DEMO ONLY` screening alert | Synthetic UI trigger flagged `DEMO ONLY — NOT FOR CLINICAL USE` (no WHO claims) |
| **M8** | Searchable records + printable register + CSV export | Search filter, print layout, age columns, and BOM/escaped CSV verified |
| **M9** | UI i18n (`te`/`hi`/`en`), summary strip, optional LLM (`"key not set"`), PWA + `README.md` | Offline PWA shell works while `/api/*` stays `NetworkOnly`; `"key not set"` visible |
| **M10** | Fresh-clone clean-room verification | [.agents/workflows/fresh-clone-test.md](./.agents/workflows/fresh-clone-test.md) passes end-to-end |

---

## 5. Agent Working Rules & Verification

1. **Before coding any milestone:** Check [docs/PROGRESS.md](./docs/PROGRESS.md), [docs/SPEC.md](./docs/SPEC.md), and [docs/DECISIONS.md](./docs/DECISIONS.md) so field names, routes, and schemas match exactly.
2. **Code quality:** Keep functions small and modular; never duplicate parser/validation logic between client and server without shared types/helpers; never put secrets or API keys in `VITE_*` client env vars.
3. **Verify after every milestone:** Follow [.agents/workflows/verify.md](./.agents/workflows/verify.md). Do not mark a milestone complete in `docs/PROGRESS.md` until all checks pass after the final edit.
4. **Update documentation if contracts change:** Any schema, API, or ADR change must update `docs/SPEC.md`, `docs/ARCHITECTURE.md`, and `docs/DECISIONS.md` in the same change.

---

## 6. Documentation Map

- **Hard Start Rules:** [.agents/rules/start-rules.md](./.agents/rules/start-rules.md)
- **Product Requirements:** [docs/PRD.md](./docs/PRD.md)
- **Technical Specification:** [docs/SPEC.md](./docs/SPEC.md)
- **Architecture:** [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- **Decision Log & Open Questions:** [docs/DECISIONS.md](./docs/DECISIONS.md)
- **Milestone Tracker:** [docs/PROGRESS.md](./docs/PROGRESS.md)
- **Hackathon Submission Checklist:** [docs/SUBMISSION.md](./docs/SUBMISSION.md)
- **Verification Workflows:** [.agents/workflows/verify.md](./.agents/workflows/verify.md), [.agents/workflows/fresh-clone-test.md](./.agents/workflows/fresh-clone-test.md)
- **Audit Report:** [docs/DOCUMENTATION_AUDIT.md](./docs/DOCUMENTATION_AUDIT.md)
