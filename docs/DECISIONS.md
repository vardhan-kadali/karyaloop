# Architecture Decision Records (ADRs) & Open Questions — KaryaLoop

This document records all architectural decisions, rejected alternatives, explicit assumptions, and genuinely open questions prior to M0 implementation.

---

## 1. Architecture Decision Records

### ADR-001: Single-Container Node/Express Serving Built Vite Assets on `3000:3000`
- **Status:** Decided
- **Context:** Mandatory rules require `docker compose up --build` to expose `3000:3000` and render the main KaryaLoop UI at `http://localhost:3000` alongside `/api/sync`.
- **Decision:** Multi-stage `Dockerfile`: Stage 1 builds React/TypeScript Vite SPA (`dist/`); Stage 2 runs Node/Express on port `3000`, serving `/api/*` JSON routes and falling back to `dist/index.html`.
- **Consequences:** Single container, zero CORS in production, Vite `/api` proxy during local dev.

### ADR-002: JSON-File Persistence with Docker Volume, Idempotent Upserts & Write-Failure Atomicity (M6)
- **Status:** Decided
- **Context:** M6 requires durable server persistence for `/api/sync` without external databases, fragile native compilation, or real patient data, and must never acknowledge records as synced if disk writes fail.
- **Decision:** Store synced synthetic records in JSON (`DATA_FILE_PATH`, container default `/app/data/synced-records.json`) inside a named Docker volume (`karyaloop_data:/app/data`). Serialize writes with an in-process promise mutex and atomic temp-file rename (`*.tmp` → `rename`), keyed by client UUID `id`. Stage upsert results in memory and **never** emit `synced[]` until atomic rename succeeds; if atomic write fails on any batch (including mixed batches containing duplicates alongside new/updated records), preserve the prior JSON file, return no `synced[]` acknowledgements, and emit `HTTP 500 STORAGE_WRITE_ERROR` marking all otherwise-valid unacknowledged items (including duplicates) `retryable: true` while preserving non-retryable validation/stale failures.
- **Alternatives Rejected:** In-memory array (lost on restart); SQLite native addons (C++/Alpine build fragility); acknowledging writes before disk commit.
- **Consequences:** Zero native build dependencies; survives `docker compose restart`; zero false sync acknowledgements; strictly synthetic demo data only.

### ADR-003: Local Rule-Based Parser Primary + Optional Server-Side LLM Extraction
- **Status:** Decided
- **Context:** App must run 100% offline for core parsing and start without `.env` or API keys, while optionally supporting LLM extraction (`SHOULD BUILD`).
- **Decision:** Run the multilingual Telugu/Hindi/English rule-based parser client-side as the primary and default path. Keep optional user-triggered LLM extraction (`POST /api/extract`) strictly on the Express backend using server-only environment variables selecting one configured provider (`LLM_PROVIDER`: `'openai_compatible'` default or `'gemini'`, with `LLM_API_KEY`, optional `LLM_MODEL`, and optional `LLM_BASE_URL`—never automatic provider switching and never `VITE_*` client secrets). When `LLM_API_KEY` is missing/empty, `/api/health`, `/api/extract` (`503 LLM_KEY_NOT_SET`), and the UI display `"key not set"`. Invalid requests return `400`, upstream failures/timeouts/malformed responses return `502`, and all provider outputs normalize into one strict schema validated against KaryaLoop domain rules without guessing unlabeled numbers; suggestions land in `needs_review` and still require explicit worker confirmation before local saving.
- **Consequences:** Zero secrets in `VITE_*` client bundles; guaranteed zero-key offline parsing.

### ADR-004: Sample Voice Clips with Playable Audio + Direct Transcript Populate Button (M3)
- **Status:** Decided
- **Context:** Evaluators and offline users often lack a microphone, reliable Telugu ASR, or internet access; browsers cannot programmatically route `<audio>` files into `SpeechRecognition`.
- **Decision:** Bundle playable static audio clips paired with matching transcripts (`SampleVoiceClip`) and a **Use Transcript** button that populates the transcript pipeline directly. **Never** attempt to feed audio files into browser `SpeechRecognition`.
- **Consequences:** Deterministic offline testing and demos without hardware mic dependencies.

### ADR-005: Confirmation-Before-Save State Machine, Synchronous Save Lock & `save_error` Retry (M4–M5)
- **Status:** Decided
- **Context:** Voice confirmation (`speechSynthesis` + `SpeechRecognition`), typed transcript extraction, and direct form editing all converge on saving to Dexie, risking acoustic self-echo, premature unconfirmed saves, same-tick duplicate writes from double-taps/StrictMode, or stuck UI/lost drafts on IndexedDB failures.
- **Decision:**
  1. Enforce linear gate `validate -> speaking_readback -> awaiting_confirmation -> explicit confirm -> saving` for **all** input modes (voice, sample clip, typed transcript, manual form). Any field edit clears prior confirmation.
  2. Stop `SpeechRecognition` during TTS with ~350ms cooldown and adaptive watchdog timeout; match Latin (`Avunu`/`Kaadu`/`Haan`/`Nahi`/`Yes`/`No`) + Unicode tokens alongside tap Confirm/Edit buttons.
  3. Generate one `draftId` UUID v4 per unsaved session and acquire a **synchronous lock** (`savingLockRef.current = true` via `useRef` or equivalent) before the first `await`. Always release the lock in `finally` after both success and failure.
  4. `await db.records.put(record)` in `try/catch/finally`. On failure, transition to `save_error` without claiming saved. Unedited retry from `save_error` retains `draftId` and existing confirmation so idempotent `put` avoids duplicates; any field edit clears confirmation and returns to `needs_review`. Rotate `draftId` only after `saved_local`.
- **Consequences:** Prevents unconfirmed saves, race duplicates, locked retries, and silent storage failures.

### ADR-006: Separated Connectivity, Backend Readiness & Sync Signals (M5–M6)
- **Status:** Decided
- **Context:** `GET /api/health` on `localhost:3000` succeeds locally even with zero internet, while `navigator.onLine` suffers from false positives ("lie-fi").
- **Decision:** Separate three signals in UI and state: (1) `browserNetworkStatus` (`navigator.onLine` advisory hint), (2) `backendStatus` (`GET /api/health` readiness probe—explicitly **not** internet proof), and (3) `syncOutcome` (`POST /api/sync` per-record results). Confirm live `SpeechRecognition` requires actual external internet separately from `/api/health`.
- **Consequences:** Honest UX with zero false "internet online" claims.

### ADR-007: Explicitly Synthetic `DEMO ONLY` UI Screening Rules Without Clinical Claims (M7)
- **Status:** Decided (`Q1` confirmed: Option B)
- **Context:** M7 requires a clearly labeled DEMO screening alert while safety rules forbid medical diagnoses, clinical classifications, WHO Z-scores, or invented thresholds.
- **Decision:** Implement M7 strictly as a non-clinical synthetic UI trigger controlled by an explicit `"Mark for Demo Review"` UI toggle (`demoReviewRequested`, defaulting `false` → `screeningFlag: 'demo_ok'`; explicitly checked `true` → `screeningFlag: 'demo_review'`), stamped everywhere with `DEMO ONLY — NOT FOR CLINICAL USE` and explanatory subtext *"Synthetic UI demonstration only. No clinical classification or WHO growth standards are implemented."* Zero WHO Z-scores, zero clinical classification terms (`underweight`/`stunted`/`wasted`/`SAM`/`MAM`), and zero numeric anthropometric thresholds exist anywhere in code. Legacy pre-M7 records stored with `screeningFlag: 'unscreened'` remain valid alongside `'demo_ok'` and `'demo_review'`, and changing the demo toggle alone never bypasses M6's normalized growth-field/transcript change rule during correction.
- **Consequences:** Safe UI demonstration without medical misinformation, zero invented cutoffs, and full M1–M6 backwards compatibility.

### ADR-008: PWA Service Worker Excluding `/api/*` (`NetworkOnly`) (M9)
- **Status:** Decided
- **Context:** Offline reload requires caching the SPA shell without serving stale `/api/health` or `/api/sync` responses.
- **Decision:** Cache static shell assets and `/samples/*` only; force `/api/*` to `NetworkOnly`. Note that non-localhost plain HTTP (`http://<LAN-IP>:3000`) restricts Service Workers and microphone access in browsers (`http://localhost:3000` is a secure context).
- **Consequences:** Reliable offline reload on `localhost:3000` and accurate backend probes.

### ADR-009: Placement of `.agents/workflows/` Files
- **Status:** Decided
- **Context:** Project requires `.agents/workflows/verify.md` and `.agents/workflows/fresh-clone-test.md`, whereas newer Antigravity builds deprecate `.agents/workflows/*.md` in favor of `.agents/skills/<name>/SKILL.md`.
- **Decision:** Keep the exact requested `.agents/workflows/` paths only and document explicitly that automatic execution as Antigravity slash commands is **not guaranteed**.

### ADR-010: Strict No-Guess Parser Policy, Enumerated Hindi Vocabulary & Bounded `0–240` Grammars (M2)
- **Status:** Decided
- **Context:** Guessing unassigned numbers silently corrupts measurements, Hindi `1–99` words are non-compositional, undefined `"0–100 lookup"` claims risk invented forms, and Telugu `200–240` / half-unit grammars need exact boundaries.
- **Decision:** Never auto-assign ambiguous, unlabeled numbers; place them in `unassignedNumbers[]` and route to `needs_review`. Define bounded `0–240` grammars matching domain caps (`ageMonths <= 240`, `heightCm <= 220`, `weightKg <= 100`):
  1. **English (`0–240`):** Units `0–19`, tens `20–90` + `1–9`, `(one|two)? hundred (and)? (1–99)` capped `<= 240`.
  2. **Telugu (`0–240`):** `0–19`, `20–90` + `1–9`, `okati? (vanda|noota) (1–99)`, exact `200` (`rendu vandalu`/`రెండు వందలు`), and `201–240` strictly via `rendu vandala`/`రెండు వందల` + `<Telugu 1..40>`. Half-units: fused stems `1.5–12.5` explicitly including `11.5` (`padakondunnara`/`పదకొండున్నర`) and spaced `<1..20> + (nara|న్నర)` (`1.5–20.5`); fused `> 12.5` and values `> 20.5` are unsupported.
  3. **Hindi (`0–240`):** Explicitly enumerated closed vocabulary (`0–20` complete in Latin + Devanagari, multiples of 5 `25–100`, `sau` `101–240` composed strictly from listed tokens `<= 240`, `dedh`/`dhai`, and enumerated `saadhe` `3.5–20.5`). Unlisted verbal forms (e.g., `21` `ikkees`, `37` `saintees`), undocumented Telugu `200+` variants, and values `>= 241` remain unparsed (`needs_review`).
- **Consequences:** Zero invented linguistic forms, zero silent measurement corruption, and 100% testable parser boundaries.

### ADR-011: Sync Partial-Batch Reconciliation, Strict UTC Validation, Canonical Comparison & Mixed-Batch Atomic Failure (M6)
- **Status:** Decided
- **Context:** Flaky networks and malformed clients can submit bad envelopes, items with missing/invalid `id`, `> 3`-digit fractional timestamps, calendar rollovers, stale updates, or mixed batches (`duplicate` + new/updated records) when atomic disk writes fail.
- **Decision:**
  1. Reject malformed batch structure with `400 INVALID_BATCH` and zero writes.
  2. Process valid batches record-by-record using `SyncItemFailure { recordIndex, id: string | null, code, retryable, message, serverUpdatedAt? }` so clients reconcile invalid/missing-ID items via `batchRecords[recordIndex]`.
  3. Enforce strict validation: `Number.isFinite` on numbers; strict enum allowlists; `parseStrictUtcMs` requiring `Z`-format UTC with years `0001–9999`, **at most 3 fractional-second digits** (rejecting `> 3` without silent truncation), explicit normalization (`.1Z`=100ms, `.01Z`=10ms, `.001Z`=1ms), `new Date(0)` + `setUTCFullYear` + `setUTCHours`, and 7-field UTC round-trip equality; exact age rounding (`months`: `Math.round(v * 10) / 10`; `years`: `Math.round(v * 12)` with `ageMonths >= 1`).
  4. Compare canonical normalized `SyncRecordPayload` fields (excluding `syncedAt` and client queue fields; strict finite-number equality without `NaN`/`-0` fallback coercion; canonical UTC millisecond equality) for `STALE_RECORD` detection: reject older `updatedAt` and equal-timestamp differing payload (`retryable: false`); treat equal-timestamp identical payload as `duplicate` (`synced`). Never overwrite newer server data.
  5. On mixed-batch `500 STORAGE_WRITE_ERROR`, emit **no `synced[]` acknowledgements** and return `failed[]` preserving `VALIDATION_ERROR`/`STALE_RECORD` (`retryable: false`) while returning all otherwise-valid unacknowledged items—including `duplicate` records as well as staged `created`/`updated` records—as `INTERNAL_ERROR` (`retryable: true`), ensuring idempotent retries stay safe.
- **Consequences:** Airtight timestamp/storage integrity and safe idempotent retries.

### ADR-012: Canonical CSV Age Serialization & Formula-Injection Protection (M8)
- **Status:** Decided
- **Context:** `GrowthRecord` stores `ageMonths`, `ageInputValue`, and `ageInputUnit`; referencing an undefined `ageInput` column creates implementation ambiguity.
- **Decision:** Export explicit columns `id,childName,ageMonths,ageInputValue,ageInputUnit,weightKg,heightCm,language,inputMode,confirmedAt,syncStatus,screeningFlag,screeningLabel` with UTF-8 BOM (`\uFEFF`), RFC 4180 quoting, and leading-trigger formula-injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`, including after leading whitespace).

---

## 2. Explicit Assumptions

| ID | Assumption | Impact if Changed |
|---|---|---|
| **A1** | Single Anganwadi center / single-worker primary workflow (no multi-worker login or multi-device merge UI). | Multi-device collaborative editing would require pull sync and conflict UI. |
| **A2** | Synthetic/fictional demo child records (`isDemoData: true`) are used exclusively; real children's PII/health data is strictly prohibited. | Real patient data would require clinical governance, auth, and encryption out of prototype scope. |
| **A3** | Evaluators run primarily on `http://localhost:3000` via Docker Compose without `.env` or API keys. | Mobile LAN testing over plain HTTP blocks Web Speech mic & PWA Service Workers unless HTTPS/tunnel is used. |
| **A4** | Bundled sample clips and typed fallback serve as offline/no-mic demo paths alongside online Web Speech API. | Pure-offline live mic ASR would require local WASM speech models (out of scope). |
| **A5** | Server `/api/sync` performs client-to-server push upserts (no automatic pull-sync into fresh browsers). | Fresh-browser hydration would require client-side pull from `GET /api/records`. |

---

## 3. Unresolved Questions (Explicitly `OPEN`)

These decisions are **not** settled by existing requirements and remain explicitly **`OPEN`** until confirmed prior to their target milestones (no requirements invented):

| ID | Question | Status | Target Milestone | Options / Notes |
|---|---|---|---|---|
| **Q1** | **Exact synthetic `DEMO ONLY` trigger mechanism for M7:** How should the non-clinical UI `demo_review` alert be triggered without inventing or implying WHO thresholds? | **Decided (Option B — M7)** | Before **M7** | **Option B approved:** Explicit `"Mark for Demo Review"` UI demo toggle (`demoReviewRequested = false` default → `demo_ok`; toggled `true` → `demo_review`), with zero anthropometric cutoffs and full M5–M6 `unscreened` compatibility. |
| **Q2** | **Sample clip audio file format & sourcing (M3):** How should static audio files in `public/samples/` be produced? | **OPEN** | Before **M3** | Option A: Compact pre-recorded spoken `.wav`/`.mp3` clips for `te`/`hi`/`en` (<100 KB each); Option B: Locally pre-generated synthesized audio assets checked into git. |
| **Q3** | **Optional LLM provider HTTP adapter (M9):** If `LLM_API_KEY` is provided optionally, which REST format should `POST /api/extract` call? | **Decided (Configurable Provider — M9)** | Before **M9** | Explicitly select one server-only provider via `LLM_PROVIDER` (`openai_compatible` default or `gemini`), configured with `LLM_API_KEY`, optional `LLM_MODEL`, and optional `LLM_BASE_URL` (`POST /api/extract` returns `503` `"key not set"` when unconfigured, `400` invalid input, `502` upstream errors, no auto-switching). |
| **Q4** | **Optional UI surfacing of `GET /api/records` (M6/M8):** Should `GET /api/records` stay strictly an API/verification view while Dexie powers the Records tab (required for 100% offline search/print/CSV), or also populate an optional online-only Server Store drawer? | **OPEN** | Before **M6** | Offline-first guarantees require Dexie to remain primary for Records search/print/CSV; optional online server-count/drawer view remains open. |
| **Q5** | **Post-doc `.agents/skills/` mirroring:** After documentation freeze, keep `.agents/workflows/*.md` as requested runbooks only, or mirror to `.agents/skills/` for native Antigravity slash commands? | **OPEN** | Post-documentation | Currently left strictly as the requested `.agents/workflows/` files only. |
