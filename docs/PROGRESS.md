# Implementation Progress Tracker — KaryaLoop

> **Current Phase:** Final Specification Hardening & Audit (Pre-M0)  
> **Application Code Status:** Not Started (`M0`–`M10` pending; zero source code/packages created yet)  
> **LOC Target:** ~300+ lines of original TypeScript/React/Node/Test code by M10

---

## Status Legend
- `[ ]` Not Started
- `[/]` In Progress
- `[x]` Complete & Verified (via [.agents/workflows/verify.md](../.agents/workflows/verify.md))

---

## Milestone Overview (`M0`–`M10`)

| Milestone | Title | Status | Key Verification Gate |
|---|---|---|---|
| **Doc** | Architecture & Planning Docs (11 files) | `[x]` | Final documentation correction pass complete in `docs/DOCUMENTATION_AUDIT.md` |
| **M0** | Docker + placeholder main screen | `[ ]` | `docker compose up --build` → `localhost:3000` serves main screen without `.env` |
| **M1** | Form + text pipeline | `[ ]` | Mobile-first entry form + typed-transcript-to-review flow + TS compile check |
| **M2** | Parser + unit tests | `[ ]` | `npx vitest run` passes `te`/`hi`/`en`, enumerated Hindi, Telugu `200–240`/`11.5` & no-guess tests |
| **M3** | Voice input + sample clips + fallback | `[ ]` | Web Speech API mic + playable clips with **Use Transcript** button + typed fallback |
| **M4** | Spoken confirmation | `[ ]` | Typed/voice → read-back → explicit confirm + synchronous `useRef` lock (`finally` release) + keyword tests |
| **M5** | Dexie + offline storage | `[ ]` | Confirmed saves survive offline reload; `save_error` retry/edit rules; separated network vs `/api/health` status |
| **M6** | Sync queue + backend API | `[ ]` | `400` batch vs `200` partial (`recordIndex`), strict `Z`-UTC (`<= 3` ms digits)/age validation, `STALE_RECORD`, mixed `500` atomic failure |
| **M7** | Screening alert | `[ ]` | Explicitly synthetic `DEMO ONLY — NOT FOR CLINICAL USE` UI alert (zero clinical/WHO claims) |
| **M8** | Records + printing + CSV | `[ ]` | Searchable records + `@media print` register + UTF-8 BOM CSV (`ageMonths,ageInputValue,ageInputUnit` + formula escape) |
| **M9** | Polish + i18n + PWA + README | `[ ]` | `te`/`hi`/`en` UI labels, summary strip, `"key not set"` LLM status, PWA SW (`/api/*` `NetworkOnly`), `README.md` |
| **M10** | Fresh-clone testing | `[ ]` | Clean clone test ([fresh-clone-test.md](../.agents/workflows/fresh-clone-test.md)) passes |

---

## Detailed Acceptance Criteria

### M0: Docker + Placeholder Main Screen
- [ ] Initialize `package.json`, `tsconfig.json`, `vite.config.ts`, `Dockerfile`, `docker-compose.yml`, `.env.example`, `.gitignore`.
- [ ] Express server serves `GET /api/health` (`llm.status: "key not set"` when unconfigured; reports backend readiness only) and built Vite React UI on port `3000`.
- [ ] `docker compose up --build` starts cleanly with **no `.env` file** and maps `3000:3000`.
- [ ] `http://localhost:3000` renders the KaryaLoop mobile-first placeholder main screen with synthetic-demo prototype notice (never raw JSON).

### M1: Form + Text Pipeline
- [ ] Mobile-first child growth entry form (`childName`, `ageInputValue` + `ageInputUnit` `'years'|'months'` → canonical `ageMonths`, `weightKg`, `heightCm`) + synthetic demo data reminder.
- [ ] Typed transcript textarea & direct form edit wired into `parsing` / `needs_review` state transitions; field edits clear prior confirmation metadata.
- [ ] TypeScript `tsc --noEmit` passes cleanly.

### M2: Parser + Unit Tests
- [ ] Implement local multilingual rule-based parser (`te`, `hi`, `en`, mixed scripts, grams/meters conversions) with explicitly bounded `0–240` rules: English (`hundred`), Telugu (`vanda`/`noota`, `rendu vandalu` `200`, `rendu vandala` + `<1..40>` `201–240`, fused half-units `1.5–12.5` including `11.5` `padakondunnara`/`పదకొండున్నర`, spaced `1.5–20.5`), and Hindi (enumerated `0–20` complete, multiples of 5 `25–100`, `sau` `101–240` from listed vocabulary, `dedh`/`dhai`, enumerated `saadhe` `3.5–20.5`).
- [ ] Enforce strict no-guess policy: ambiguous/unlabeled numbers, unlisted Hindi verbal numbers, undocumented Telugu `200+` variants, fused Telugu half-units `> 12.5`, and out-of-range `>= 241` words stay unparsed (`unassignedNumbers[]` / `needs_review`).
- [ ] Implement exact canonical age conversion/rounding (`months`: `Math.round(v * 10) / 10`; `years`: `Math.round(v * 12)` rejecting values rounding to `0` months).
- [ ] Implement Vitest suite (`35+` cases covering `te`/`hi`/`en`, Telugu `200`, `201`, `221`, `235`, `240`, `241` rejection, `11.5` fused+spaced half-units, Hindi enumerated vocabulary + unlisted fallback, fractional years, unlabeled numbers, garbage text).
- [ ] `npx vitest run` passes 100%.

### M3: Voice Input + Sample Clips + Fallback
- [ ] Integrate browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) with `te-IN`, `hi-IN`, `en-IN` selector and unsupported/offline error handling (acknowledging cloud ASR requires internet).
- [ ] Bundle playable sample voice clips paired with matching transcripts and direct **Use Transcript** button (never feeding audio files into `SpeechRecognition`).
- [ ] Typed transcript fallback remains continuously usable offline.

### M4: Spoken Confirmation
- [ ] Implement `speechSynthesis` read-back of validated fields with half-duplex mic shutdown and ~350ms cooldown (for voice, sample clip, typed transcript, and manual form entry).
- [ ] Handle missing OS voices and `onend` hangs cleanly with adaptive watchdog timeout.
- [ ] Match spoken `Avunu`/`Kaadu`/`Haan`/`Nahi`/`Yes`/`No` (Latin + Unicode scripts) alongside accessible tap Confirm/Edit buttons.
- [ ] Enforce confirmation-before-save gate (`validate -> speaking_readback -> awaiting_confirmation -> explicit confirm`), single `draftId`, and synchronous `useRef` saving lock (`savingLockRef`) released in `finally`.
- [ ] Add Vitest unit tests for confirmation keyword matching, typed/edit transitions, and synchronous duplicate-save lock + release.

### M5: Dexie + Offline Storage
- [ ] Implement `KaryaLoopDB` (`records` table) in Dexie/IndexedDB.
- [ ] Persist confirmed records locally only after explicit confirmation using idempotent `db.records.put(record)`, with `syncStatus: 'pending_sync'`, `syncRetryable: true`, `screeningFlag: 'unscreened'` (pre-M7), and `isDemoData: true`; rotate `draftId` only after `saved_local`.
- [ ] Await Dexie writes in `try/catch/finally` (releasing `savingLockRef`); on failure, transition to `save_error` without claiming saved. Unedited retries keep `draftId` and confirmation; any field edit clears confirmation and returns to `needs_review`.
- [ ] Implement separated status indicators: Browser Network Hint (`navigator.onLine`) and Backend Readiness (`GET /api/health` probe—explicitly **not** internet proof).
- [ ] Confirm saved records persist across offline browser reloads; add Vitest tests for `save_error` retry/edit behavior.

### M6: Sync Queue + Backend API
- [ ] Implement pending sync queue UI (counts, retry errors, manual **Sync Now** button, auto-sync when backend is reachable) reconciling `200 OK` and `500 STORAGE_WRITE_ERROR` using `failure.id` with `batchRecords[failure.recordIndex]?.id` fallback.
- [ ] Implement Express `POST /api/sync` and `GET /api/records` backed by mutex-guarded atomic JSON-file store inside Docker named volume (`/app/data/synced-records.json`).
- [ ] Enforce `400 INVALID_BATCH` for malformed batch structure vs `200 OK` partial-batch processing (`recordIndex` + nullable `id` in `failed[]`) with strict validation (`Number.isFinite`, enums, `parseStrictUtcMs` for years `0001–9999` with `<= 3` fractional digits normalized `.1Z=100ms`/`.01Z=10ms`/`.001Z=1ms` and 7-field UTC check, exact age conversion consistency, `isDemoData === true`).
- [ ] Enforce `STALE_RECORD` policy with canonical `SyncRecordPayload` comparison (excluding `syncedAt`, strict finite-number comparison without `NaN`/`-0` coercion, canonical UTC millisecond equality): reject older `updatedAt` and equal-timestamp mismatched payload (`retryable: false`, non-retryable until locally edited bumping `updatedAt`); treat equal-timestamp identical payload as `duplicate` (`synced`). Never overwrite newer server records.
- [ ] Enforce mixed-batch atomic write-failure honesty: never emit `synced[]` acknowledgements on failure; return `500 STORAGE_WRITE_ERROR` preserving `VALIDATION_ERROR`/`STALE_RECORD` (`retryable: false`) while returning all otherwise-valid unacknowledged items (including `duplicate` records and staged `created`/`updated` records) as `INTERNAL_ERROR` (`retryable: true`).
- [ ] Add Vitest integration tests covering `400` vs `200` partial (`recordIndex` fallback), strict validation (`0000`/`2026-02-29`/`.1234Z`/`.1Z`/fractional years), `STALE_RECORD` + canonical normalization, mocked atomic write `500` failure on mixed batches (`duplicate` + `created`/`updated` + invalid) + safe idempotent retry, and persistence across `docker compose restart`.

### M7: Screening Alert
- [ ] Implement purely synthetic `DEMO ONLY` UI alert evaluator (`src/screening/`) **after confirming `Q1` in `docs/DECISIONS.md`**.
- [ ] Display explicit `DEMO ONLY — NOT FOR CLINICAL USE` banner on alerts; zero diagnoses, clinical classifications, WHO Z-scores, or invented medical thresholds.
- [ ] Add Vitest unit tests verifying synthetic trigger behavior and required non-clinical disclaimers.

### M8: Records + Printing + CSV
- [ ] Searchable records list (substring filter on `childName`/`rawTranscript` + status tabs including `Sync Failed`).
- [ ] Print-friendly Anganwadi register (`@media print`) with clear `DEMO PROTOTYPE ONLY` header.
- [ ] UTF-8 BOM CSV download with exact columns (`id,childName,ageMonths,ageInputValue,ageInputUnit,weightKg,heightCm,language,inputMode,confirmedAt,syncStatus,screeningFlag,screeningLabel`), RFC 4180 quoting, and formula-injection guard (`=`, `+`, `-`, `@`, `\t`, `\r` including after leading whitespace).
- [ ] Add Vitest unit tests for CSV age serialization, formula escaping, and search filter logic.

### M9: Polish + i18n + PWA + README
- [ ] Telugu / Hindi / English UI label dictionary & language switcher (`en`, `te`, `hi`).
- [ ] Compact summary strip (Total, Pending Sync, Sync Failed, DEMO Alerts).
- [ ] Optional server-side `POST /api/extract` displaying `"key not set"` cleanly (`503`) when `LLM_API_KEY` is missing, falling back to local parser.
- [ ] PWA manifest & Service Worker caching app shell while keeping `/api/*` `NetworkOnly`.
- [ ] Complete `README.md` (setup, architecture, offline guarantees, demo steps, honest limitations).

### M10: Fresh-Clone Testing
- [ ] Execute full clean-room verification per [.agents/workflows/fresh-clone-test.md](../.agents/workflows/fresh-clone-test.md).
- [ ] Confirm ~300+ lines of original application code.
- [ ] Complete final `docs/SUBMISSION.md` readiness sign-off.
