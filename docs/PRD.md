# Product Requirements Document (PRD) — KaryaLoop

> **Tagline:** "Speak once. Works offline. Syncs later."  
> **Hackathon:** "India Runs on Voice" (Scaler x Wispr Flow)  
> **Status:** Pre-M0 Specification (Documentation Freeze Audit)

---

## 1. Problem Statement & Target Users

### Problem
Anganwadi workers in low-network areas of Andhra Pradesh spend time entering child growth information into paper registers and digital systems. Network availability, repetitive data entry, and unreliable app behaviour create difficulties during field visits.

### Target Users
- **Primary Persona:** Anganwadi worker operating on a mobile browser or clinic tablet in rural and tribal areas of Andhra Pradesh with intermittent connectivity, comfortable speaking Telugu, Hindi, or English (often code-switched).
- **Secondary Persona (Hackathon Evaluator):** Judge testing locally via `docker compose up --build` on `http://localhost:3000` (with or without microphone, internet, or API keys).

---

## 2. Core User Workflow & Offline Guarantees

### 8-Step Core Workflow
1. Worker opens the mobile-first child growth entry screen (`http://localhost:3000`).
2. Worker speaks a synthetic child's name, age, weight, and height via Web Speech API mic (or plays a bundled sample voice clip and taps **Use Transcript**, or enters/edits via the typed transcript box or form fields).
3. A local rule-based multilingual parser (`te` / `hi` / `en`) extracts structured fields (`childName`, `ageMonths` from `ageInputValue`/`ageInputUnit`, `weightKg`, `heightCm`). Ambiguous, unlabeled numbers are **never** auto-assigned; missing or ambiguous fields send the entry to `needs_review` so the worker can correct them.
4. Once all 4 fields are valid, app reads the extracted summary aloud via `window.speechSynthesis` (with missing-voice / timeout fallback).
5. Worker explicitly confirms via spoken keyword (`Avunu`, `Kaadu`, `Haan`, `Nahi`, `Yes`, `No` or script equivalents) or one-tap Confirm / Edit buttons.
6. Only upon explicit confirmation is **one** synthetic demo record (`isDemoData: true`) saved locally into Dexie (IndexedDB) with `syncStatus: "pending_sync"`, and any `DEMO ONLY` UI alert badge is shown. If IndexedDB fails, the app surfaces the failure honestly and never claims saved.
7. When the backend sync server is reachable, pending records sync idempotently to Node/Express `POST /api/sync` (automatically or via manual **Sync Now**), reconciling partial batches and protecting newer server records against stale overwrites.
8. Worker searches locally saved records, opens a clean printable Anganwadi register view, or exports records as CSV—all 100% offline.

### Offline vs. Backend vs. Internet Guarantees
- **100% Offline Guaranteed (once loaded / PWA-cached in M9):** Form entry, typed transcript entry, bundled sample clip playback + **Use Transcript**, local rule-based parsing, validation, tap confirmation (and local TTS where OS voices exist), synthetic `DEMO ONLY` alert evaluation, Dexie local save, search/filter, printable register, and CSV export.
- **Requires Reachable Backend:** `GET /api/health` readiness checks, `POST /api/sync`, `GET /api/records`, and optional `POST /api/extract`.
- **Typically Requires Public Internet:** Live browser Web Speech API (`SpeechRecognition`) and optional external LLM extraction (when `LLM_API_KEY` is configured).

---

## 3. Feature Scope & Milestone Mapping

### MUST BUILD
| Feature | Milestone | Acceptance Summary |
|---|---|---|
| Mobile-first child growth entry screen | M0, M1 | Responsive single-column entry UI served at `http://localhost:3000` with synthetic-data notice |
| Transcript input & rule-based multilingual parser | M1, M2 | Typed-transcript & form review flow; extracts `childName`, `ageMonths`, `weightKg`, `heightCm` across `te`/`hi`/`en`; never auto-assigns unlabeled numbers; compound-number Vitest coverage |
| Browser Web Speech API microphone input | M3 | Mic capture for `te-IN`, `hi-IN`, `en-IN` with clear error/unsupported banner |
| Sample voice clips & typed fallback | M3 | Bundled playable audio clips + matching transcripts + direct **Use Transcript** button (never feeding audio files into `SpeechRecognition`) + editable text box |
| Spoken read-back & confirmation loop | M4 | `speechSynthesis` read-back + strict confirmation-before-save (`Avunu`/`Kaadu`/`Haan`/`Nahi`/`Yes`/`No` + tap buttons) + duplicate-save lock + mic echo gating |
| Dexie + IndexedDB offline storage | M5 | Confirmed records saved locally in `KaryaLoopDB` (`save_error` honesty on write failure) and survive offline reloads |
| Separated connectivity & backend indicator | M5 | Distinct indicators for browser network hint (`navigator.onLine`), backend readiness (`GET /api/health`), and sync queue state—never treating `/api/health` as internet proof |
| Pending sync queue & manual sync | M6 | Queue counter, partial-batch retryable vs non-retryable failure handling, manual **Sync Now**, auto-sync when backend is reachable |
| Node/Express `/api/sync` endpoint | M6 | Strict validation, `400` malformed-batch vs `200` partial-batch responses, `STALE_RECORD` protection, and idempotent UUID upserts into Docker-volume JSON file |
| Clearly labeled DEMO screening alert | M7 | Purely synthetic UI trigger visibly stamped `DEMO ONLY — NOT FOR CLINICAL USE` (zero clinical diagnoses, WHO Z-scores, or invented cutoffs) |
| Searchable records, printable register & CSV export | M8 | Filter by name/status, `@media print` register view, UTF-8 BOM CSV with explicit age columns and formula-injection escaping |

### SHOULD BUILD
| Feature | Milestone | Acceptance Summary |
|---|---|---|
| Telugu / Hindi / English interface labels | M9 | Language toggle translates UI labels, prompts, and buttons across `en`, `te`, `hi` |
| Summary strip | M9 | Compact header strip showing Total Saved, Pending Sync, and DEMO Alert counts |
| Optional LLM extraction with rule-based fallback | M9 | Server-side `/api/extract` if `LLM_API_KEY` is configured; explicitly shows `"key not set"` when absent and uses local rule-based parser |
| PWA & Service Worker | M9 | App shell cached for offline reload while `/api/*` uses `NetworkOnly` |

### DO NOT BUILD (Explicit Out-of-Scope)
- Login, authentication, user accounts, or role-based permissions.
- Real children's personal data (PII) or real clinical/health records (synthetic demo data allowed and required).
- Poshan Tracker integration or external government APIs.
- Attendance tracking, ration inventory, or non-growth Anganwadi workflows.
- Complex BI/analytics dashboards or multi-user conflict resolution UIs.
- External databases, paid APIs, or mandatory cloud services.

---

## 4. Non-Functional Requirements

- **Zero-Config Boot:** `docker compose up --build` exposes `3000:3000`, serves main UI at `http://localhost:3000`, and requires zero `.env` or API keys.
- **Data Integrity:** Confirmation before save; one local record per confirmed submission; zero silent data loss on IndexedDB failures; zero stale overwrites on server sync.
- **Mobile Ergonomics:** Large touch targets (minimum `44x44px`), high-contrast status indicators (`Browser Network` / `Backend Sync Server` / `Pending Sync` / `DEMO ONLY`), minimal typing required.
- **Original Codebase:** Substantial, original TypeScript/React/Node codebase (~300+ original LOC across frontend, parser, Dexie store, backend, and tests).

---

## 5. Honest Limitations & Disclaimers

1. **Browser Speech Recognition Requires Internet:** Standard Chromium `SpeechRecognition` streams audio to vendor servers; live mic capture typically fails offline even when the local Docker backend (`GET /api/health`) is reachable.
2. **Telugu Speech Recognition Accuracy Varies:** `te-IN` ASR and OS TTS voices may be unreliable or missing on some desktop/mobile browsers; sample clips, typed fallback, and tap buttons remain accessible.
3. **No Poshan Tracker Integration:** KaryaLoop is a standalone hackathon prototype with CSV/print export only.
4. **No Medical Diagnosis or Claims:** KaryaLoop is not a medical device and makes zero diagnostic or clinical classification claims. Synthetic demo records (`isDemoData: true`) are allowed; real children's PII or real health data is strictly prohibited.
5. **Unverified Screening Thresholds:** M7 uses explicitly synthetic `DEMO ONLY` placeholder rules solely to demonstrate the alert UI workflow. Authoritative WHO Child Growth Standards (`Z`-scores by age and sex) and clinical cutoffs are **not** implemented and must not be inferred.
6. **Legacy Antigravity Workflow Files:** `.agents/workflows/*.md` files are maintained as requested runbooks; automatic Antigravity slash-command execution is not guaranteed.

---

## 6. Product Assumptions & Open Questions

- **Assumption A1:** Demo evaluators may run on machines without a working microphone, internet access, or Telugu OS voice packs; therefore, bundled sample clips with direct transcript population and typed fallback are first-class demo paths.
- **Assumption A2:** Single Anganwadi center / single device primary workflow (no multi-worker login UI).
- **Open Questions (`Q1`–`Q5`):** All genuinely unresolved decisions (`Q1` synthetic M7 trigger mechanism, `Q2` sample audio asset production, `Q3` optional LLM provider HTTP format, `Q4` optional UI surfacing of `GET /api/records`, `Q5` post-doc `.agents/skills/` mirroring) are explicitly tracked as `OPEN` in [docs/DECISIONS.md](./DECISIONS.md).
