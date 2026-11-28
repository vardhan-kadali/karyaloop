# KaryaLoop

> **"Speak once. Works offline. Syncs later."**

KaryaLoop is a voice-first, offline-first prototype for child growth record entry designed for Anganwadi workers in rural and tribal areas of Andhra Pradesh (built for the *"India Runs on Voice"* hackathon).

> **PROTOTYPE & CLINICAL DISCLAIMER:** KaryaLoop is a hackathon prototype using **synthetic/fictional demo data only (`isDemoData: true`)**. It is **not** a clinical tool or medical device, makes **zero** diagnostic claims, and implements **no** WHO Child Growth Standards or Z-score thresholds. Real children's personal data (PII) or clinical health records must never be entered or stored.

---

## Current Project Status (`M0`–`M3` Implemented; `M4`–`M9` Pending)

| Milestone | Scope | Current Status |
|---|---|---|
| **M0** | Express + Vite foundation (`localhost:3000`, `/api/health`) & Docker configs | Implemented (`npm start`, Docker execution pending) |
| **M1** | Mobile-first entry form, canonical age conversion (`years`/`months` → `ageMonths`), strict validation & unconfirmed draft separation | Implemented |
| **M2** | Deterministic offline multilingual rule-based parser (`en`, `te`, `hi`, mixed) with no-guess `unassignedNumbers[]` & manual-conflict preservation | Implemented |
| **M3** | Browser Web Speech API mic input (`te-IN`, `hi-IN`, `en-IN`), offline synthesized `.wav` sample clips + **Use Transcript**, and continuous typed fallback | Implemented (automated unit/HTTP checks done; live Chrome mic/audio playback check pending) |
| **M4–M9** | Spoken read-back (`speechSynthesis`), confirmation gate, Dexie/IndexedDB local storage, `/api/sync` queue & JSON store, synthetic `DEMO ONLY` alert, search/print/CSV, UI i18n, optional LLM extraction, PWA | **Not Implemented Yet** |

---

## Key Features Currently Implemented (`M0`–`M3`)

### 1. Multilingual Rule-Based Parsing (`M2`, 100% Local Offline)
- Parses **English**, **Telugu** (Latin & Telugu script), **Hindi** (Latin & Devanagari script), and code-switched transcripts in TypeScript with zero network or LLM calls:
  - Extracts `childName`, `ageMonths` (`ageInputValue` + `ageInputUnit` `'years' | 'months'`), `weightKg` (including grams → kg), and `heightCm` (including meters `< 3` → cm).
  - Supports bounded `0–240` verbal number grammars:
    - **English:** `0–99`, `hundred` compositions `100–240`.
    - **Telugu:** `1–99`, `vanda`/`noota` `100–199`, `rendu vandalu` (`200`), strict oblique `rendu vandala` + `1–40` (`201–240`), fused half-units `1.5–12.5` (including `11.5` `padakondunnara`/`పదకొండున్నర`), and spaced `1.5–20.5` (`nara`/`న్నర`).
    - **Hindi:** Closed enumerated vocabulary `0–20`, multiples of 5 `25–100`, bounded `sau` `101–240`, `dedh`/`dhai`, and enumerated `saadhe` `3.5–20.5`.
  - **Strict No-Guess Policy:** Unlabeled or ambiguous numbers go into `unassignedNumbers[]` without guessing; out-of-range verbal values (`>= 241`) and unlisted number words stay unparsed and route to `needs_review`.
  - **Manual Edit Preservation:** Preserves manually edited form fields if a subsequent transcript extraction conflicts and surfaces explicit conflict warnings.

### 2. Browser Voice Input, Sample Clips & Typed Fallback (`M3`)
- **Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`):** Supports `te-IN`, `hi-IN`, and `en-IN` selection, live interim transcript preview kept strictly separate from finalized text, append-only merging with duplicate/cumulative replay protection, automatic M2 parsing on completion into `needs_review`, and clear permission/error recovery (`not-allowed`, `network`, `audio-capture`, `no-speech`, unsupported browser/context).
- **Bundled Sample Voice Clips (`public/samples/`):** Three `< 100 KB` locally synthesized RIFF PCM `.wav` clips (`sample-en-01.wav`, `sample-hi-01.wav`, `sample-te-01.wav`) playable offline via `<audio>` with a **Use Transcript** button (audio is never passed into `SpeechRecognition`).
- **Continuous Typed Fallback:** Structured entry fields and the typed transcript box (`Extract Fields`) remain usable offline at all times.
- **No Unconfirmed Confirmation/Save Claims:** Review state explicitly marks every entry **`ENTERED DRAFT ONLY — NOT CONFIRMED OR SAVED`** until M4–M5 are implemented.

---

## Technology Stack

- **Frontend:** React `18`, TypeScript `5`, Vite `6`
- **Backend (`M0` baseline):** Node.js + Express `4` (`GET /api/health` readiness endpoint and static SPA serving in production mode)
- **Testing:** Vitest `4` (`m2` parser + `m3` voice suites) + Node.js built-in `node:test` (`m1` pipeline & validation suite)
- **Containerization Config (`M0` + `M3` assets):** Multi-stage `Dockerfile` + `docker-compose.yml` (`3000:3000`)

---

## Local Development & Verification

### Prerequisites
- Node.js `20+` (local development and tests verified on Node `v24.22.1`)

### Install Dependencies
```bash
npm ci
```

### Run Local Development Mode (API + Vite HMR)
Start the API-only Express server (`localhost:3000`) and the Vite dev server (`localhost:5173`, proxying `/api/*` to `3000`) in separate terminals:
```bash
npm run dev:server
```
```bash
npm run dev:client
```
Open `http://localhost:5173` in your browser.

### Run Local Production Build
```bash
npm run build
npm run build:server
npm start
```
Open `http://localhost:3000` in your browser. No `.env` file or API keys are required (`/api/health` reports `"storage": { "ready": false }` and `"llm": { "status": "key not set" }`).

### Run Static Checks & Tests
```bash
npm run typecheck
npm test
npx vitest run
npm audit
```

---

## Known Limitations & Pending Verifications

- **Speech Recognition Requires Browser Support & Usually Internet:** Standard Chromium `SpeechRecognition` sends audio to vendor cloud ASR servers and typically requires public internet access (distinct from local `GET /api/health`, which probes local Express reachability only). KaryaLoop itself never records, stores, or uploads raw microphone audio.
- **OS Sample Audio Synthesis Note:** Because no native `te-IN` or `hi-IN` Windows OS voices were present on the build host, `sample-te-01.wav` and `sample-hi-01.wav` were locally synthesized offline using Windows WinRT `Microsoft Heera (en-IN)` phonetic SSML aligned to their Romanized `SPEC.md` transcripts.
- **Unimplemented Milestones (`M4`–`M9`):** Spoken confirmation (`speechSynthesis`), IndexedDB storage (Dexie), batch sync (`POST /api/sync`), synthetic `DEMO ONLY` alert badges, searchable/printable register & CSV export, UI i18n label switching, optional `/api/extract`, and PWA offline caching are **not** built yet.
- **Pending Runtime Checks:**
  - `docker compose up --build` has not yet been executed locally.
  - Live interactive Chromium browser verification (physical mic capture, browser `<audio>` playback evaluation, and `360px` DOM layout measurement) could not run automatically while Chrome remote debugging was inactive and remains pending manual verification.

---

## Project Documentation

- [Engineering & Agent Instructions](AGENTS.md)
- [Product Requirements (PRD)](docs/PRD.md)
- [Technical Specification (SPEC)](docs/SPEC.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Architecture Decisions & Open Questions](docs/DECISIONS.md)
- [Milestone Progress Tracker](docs/PROGRESS.md)
