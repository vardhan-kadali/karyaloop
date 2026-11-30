# KaryaLoop

> **"Speak once. Works offline. Syncs later."**

KaryaLoop is a voice-first, offline-first prototype for child growth record entry designed for Anganwadi workers in rural and tribal areas of Andhra Pradesh (built for the *"India Runs on Voice"* hackathon).

> **PROTOTYPE & CLINICAL DISCLAIMER — `DEMO ONLY — NOT FOR CLINICAL USE`:**  
> KaryaLoop is a hackathon prototype using **synthetic/fictional demo data only (`isDemoData: true`)**. It is **not** a clinical tool or medical device, makes **zero** diagnostic or nutritional claims, and implements **no** WHO Child Growth Standards or Z-score thresholds. Real children's personal data (PII) or clinical health records must never be entered, stored, or committed.

---

## Milestone Status (`M0`–`M9` Implemented; `M10` Clean-Room Testing Pending)

| Milestone | Scope | Status |
|---|---|---|
| **M0** | Node/Express + Vite SPA static serving (`localhost:3000`, `GET /api/health`) & Docker configuration | Implemented |
| **M1** | Mobile-first growth entry form (`years`/`months` → canonical `ageMonths`), strict validation & `needs_review` workflow | Implemented |
| **M2** | Deterministic offline multilingual rule-based parser (`en`, `te`, `hi`, mixed) with no-guess `unassignedNumbers[]` | Implemented |
| **M3** | Browser Web Speech API (`te-IN`, `hi-IN`, `en-IN`), offline `.wav` sample voice clips + **Use Transcript**, and continuous typed fallback | Implemented |
| **M4** | `speechSynthesis` read-back with half-duplex mic echo gating, adaptive watchdog, spoken keywords (`Avunu`/`Kaadu`/`Haan`/`Nahi`/`Yes`/`No`) & tap confirmation | Implemented |
| **M5** | Dexie + IndexedDB (`KaryaLoopDB`) confirmed-only offline persistence, synchronous save lock, `save_error` honesty & separated status indicators | Implemented |
| **M6** | Pending sync queue, `POST /api/sync`, `GET /api/records`, atomic JSON-file store, partial-batch reconciliation, `STALE_RECORD` guard & failed-record correction workflow | Implemented |
| **M7** | Explicitly synthetic `DEMO ONLY — NOT FOR CLINICAL USE` UI screening alert toggle (`demo_ok` / `demo_review`) with zero clinical thresholds | Implemented |
| **M8** | Offline searchable/filterable local records, A4 landscape `@media print` register (`9` columns), and UTF-8 BOM CSV export (`13` ADR-012 columns + formula-injection guard) | Implemented |
| **M9** | Multilingual UI switcher (`English`, `తెలుగు`, `हिन्दी`), read-only summary strip, optional server `POST /api/extract` (`"key not set"`), PWA manifest/Service Worker (`/api/*` `NetworkOnly` + draft-safe updates), accessibility polish & updated `README.md` | Implemented |
| **M10** | Fresh-clone clean-room verification ([.agents/workflows/fresh-clone-test.md](.agents/workflows/fresh-clone-test.md)) | Pending |

---

## Quick Start

### 1. Single-Container Docker Run (Zero `.env`, `3000:3000`)
```bash
docker compose up --build
```
Open `http://localhost:3000` in your browser. No `.env` file or API keys are required (`GET /api/health` reports `"llm": { "configured": false, "status": "key not set" }`).

### 2. Local Development (Express API + Vite HMR)
Requires Node.js `20+`:
```bash
npm ci
npm run dev:server
```
In a second terminal:
```bash
npm run dev:client
```
Open `http://localhost:5173` (Vite proxies `/api/*` to `http://127.0.0.1:3000`).

### 3. Local Production Build
```bash
npm run build
npm run build:server
npm start
```
Open `http://localhost:3000`.

---

## Free Cloud Deployment (Render Free + Neon Free PostgreSQL)

KaryaLoop supports **\$0 free public deployment** without payment cards, while preserving full zero-`.env` Docker/local JSON-file fallback:

1. **Create a Free Neon PostgreSQL Database (No Card Required):**
   - Sign up for Neon Free Tier and create a PostgreSQL project.
   - Copy the **Pooled connection string** (hostname containing `-pooler`, powered by PgBouncer in transaction mode).
   - Remote `?sslmode=require` strings are automatically normalized to `?sslmode=verify-full` by `server/store/postgresStore.ts` for verified TLS without driver deprecation warnings.
   - **Never** commit `DATABASE_URL` to git or expose it via any `VITE_*` client variable.
2. **Deploy via Render Blueprint ([render.yaml](render.yaml)) on Render Free Tier (No Card Required):**
   - Connect your GitHub repository to Render as a Blueprint or Web Service using `render.yaml`:
     - `runtime: node`, `plan: free`, `NODE_VERSION: 20.18.0`, `NODE_ENV: production`
     - `buildCommand: npm ci --include=dev && npm run build && npm run build:server` (`--include=dev` ensures Vite & TypeScript compile when `NODE_ENV=production`)
     - `startCommand: npm start` (`node dist-server/index.js --prod`, binding Render's injected `PORT`)
     - `healthCheckPath: /api/livez` (fast HTTP `200` liveness check without querying PostgreSQL)
   - Paste your Neon **Pooled** connection string when Render prompts for `DATABASE_URL` (`sync: false`).
   - Do **not** set `LLM_API_KEY` unless you want optional AI extraction enabled; `render.yaml` keeps optional LLM unconfigured so `/api/health` and UI cleanly show **`"key not set"`**. You can add `LLM_API_KEY`, `LLM_PROVIDER`, `LLM_MODEL`, `LLM_BASE_URL`, and `LLM_TIMEOUT_MS` later in the Render Dashboard Environment tab if desired.
3. **Zero-Config Local & Docker JSON Fallback Preserved:**
   - Whenever `DATABASE_URL` is absent or blank (such as `docker compose up --build` or `npm start` without `.env`), KaryaLoop automatically uses atomic JSON-file storage (`DATA_FILE_PATH` or `./data/synced-records.json`), keeping PostgreSQL strictly optional.

### Cloud Cold-Start Resilience & Free-Tier Operational Limits

- **Render Free Spin-Down & Ephemeral Disk:** Free web services have an ephemeral local filesystem (hence `DATABASE_URL` is needed for durable cloud sync) and automatically spin down after **15 minutes** of no inbound HTTP traffic, taking **~60 seconds** on the next request (`750` free instance hours/month per workspace). `/api/livez` does not prevent inactivity spin-down.
- **Neon Free Auto-Suspend & Quotas:** Free computes suspend after **5 minutes** of inactivity (~300–500 ms wake-up delay on first query) within Neon's permanent free limits (`1 GB` storage, `100 CU-hours/month`, `5 GB` egress, hard-stopped rather than auto-billed).
- **Client Cold-Start Handling:** Loopback development keeps exact local timeouts (`3000 ms` health, `8000 ms` sync, `10000 ms` optional AI). On remote cloud origins, the browser extends runtime timeouts to **`65000 ms`** cleanly without altering exported constants, prevents stale overlapping health probes, shows a localized waking-server notice after **`4 seconds`**, and keeps offline entry, parsing, confirmation, and Dexie local saves completely unblocked while sleeping instances wake.

---

## Architecture & Offline / Connectivity Boundaries

KaryaLoop explicitly separates three distinct runtime states instead of treating local backend reachability as internet access:

1. **100% Offline Core (Zero Network or Backend Required Once Loaded / PWA-Cached):**
   - Entry form (`childName`, `ageInputValue` + `ageInputUnit` `'years'|'months'` → `ageMonths`, `weightKg`, `heightCm`)
   - Bundled sample clip audio playback (`<audio>`) + direct **Use Transcript** population (audio files are never passed into `SpeechRecognition`)
   - Typed note input + local deterministic multilingual rule-based parser (`te`, `hi`, `en`) with strict no-guess `unassignedNumbers[]`
   - Read-back (`speechSynthesis` when OS voices exist, with watchdog fallback) & explicit tap confirmation
   - Synthetic `DEMO ONLY` alert evaluation
   - Dexie + IndexedDB confirmed-only storage (`KaryaLoopDB`) & `save_error` retry/edit recovery
   - Read-only `SummaryStrip`, records search/filters, A4 landscape printable register, and UTF-8 BOM CSV export
2. **Requires Reachable KaryaLoop Express Backend (works locally without public internet):**
   - `GET /api/livez` (fast platform liveness probe returning HTTP `200` without touching storage)
   - `GET /api/health` (backend + storage + optional LLM readiness probe — explicitly **not** internet proof)
   - `POST /api/sync` & `GET /api/records` (uses optional PostgreSQL when `DATABASE_URL` is set, or atomic JSON-file fallback when unset, with idempotent UUID upserts and canonical `STALE_RECORD` protection)
   - Optional `POST /api/extract` (server-side AI extraction route; returns HTTP `503` `"key not set"` when `LLM_API_KEY` is unconfigured)
3. **Typically Requires Public Internet:**
   - Live browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`), which streams audio to browser vendor cloud ASR services
   - External LLM provider requests when `LLM_API_KEY` is configured

---

## Optional Server-Side LLM Extraction (`POST /api/extract`)

KaryaLoop runs its deterministic local rule-based parser by default and **never** exposes API keys to client bundles (`VITE_*` variables are prohibited). Optional AI extraction lives exclusively behind Express `POST /api/extract` and configures one explicit provider via server environment variables (see [.env.example](.env.example)):

| Variable | Default | Purpose |
|---|---|---|
| `LLM_PROVIDER` | `openai_compatible` | Explicit provider selector: `'openai_compatible'` or `'gemini'` (never auto-switches). |
| `LLM_API_KEY` | *(empty)* | Server-only API key. When absent/empty, `/api/health` and `/api/extract` (`503`) show **`key not set`**. |
| `LLM_MODEL` | `gpt-4o-mini` / `gemini-2.5-flash` | Optional model override for the selected provider. |
| `LLM_BASE_URL` | Provider default | Optional custom `http(s)` endpoint URL (without embedded credentials). |
| `LLM_TIMEOUT_MS` | `8000` | Upstream request timeout (`50–60000` ms). |

- **Review-Only Safety:** AI suggestions return `suggestionOnly: true` (`parserSource: 'llm_optional'`), never bypass confirmation/save gates, never persist records, and pass through `reconcileParsedFieldsWithForm()` so worker-edited or corrected fields are never overwritten.
- **Known Verbal-Number Grounding Limitation:** In `server/routes/extract.ts`, the server-side `extractGroundedTranscriptNumbers` check verifies digits, decimals, simple word tokens (`0–20`, tens, `100`, Hindi `dedh`/`dhai`, and Telugu `1.5–3.5`) before returning `unassignedNumbers[]`. Multi-word verbal compound phrases (e.g., `"eighty five"`, `"iravai rendu"`, `"saadhe das"`) are not composed by the server grounding filter and may be omitted from AI `unassignedNumbers[]`. Workers are prompted to verify AI suggestions against their raw note and can run the offline rule-based **Extract Fields** parser (which supports bounded `0–240` `en`/`te`/`hi` verbal compounds) in one tap.

---

## PWA Caching & Draft-Safe Updates

- **Service Worker Scope (`public/sw.js` + Vite precache manifest):**
  - Precache covers the versioned app shell (`/`, `/index.html`, `/manifest.webmanifest`, hashed `/assets/*`, `/icons/*`, and `/samples/*.wav`) for reliable offline reload.
  - All `/api/*` requests (`GET`, `POST`, health, sync, records, extract) use strictly **`NetworkOnly`** and never touch Cache Storage.
- **Draft-Preserving Update Lifecycle:**
  - New Service Workers install in the background (`waiting`) and **never** call `skipWaiting()` or reload the page automatically.
  - While an unconfirmed or active draft exists in memory (`needs_review`, staged/confirmation states, non-empty transcript/form inputs, or active correction mode), update activation and reload are **strictly blocked** until the worker saves (`saved_local`) or clears/discards the draft.

---

## Multilingual UI, Records Search, Print & CSV

- **Independent UI Switcher (`English` / `తెలుగు` / `हिन्दी`):** Translates screen labels, hints, status cards, and summary strip without changing draft/voice locale or clearing active drafts/confirmations.
- **Summary Strip:** Displays read-only `Total Saved`, `Pending Sync`, `Sync Failed`, and `DEMO Alerts` counts (`DEMO ONLY — NOT FOR CLINICAL USE`).
- **Offline Records (`M8`):** Full-text/filter queries, `All` / `Pending Sync` / `Synced` / `Sync Failed` / `Demo Alert` tabs, A4 landscape printable register (`9` columns, repeated headers, UTC timestamp, `DEMO ONLY` disclaimer), and UTF-8 BOM CSV export with exact `13` ADR-012 columns (`id,childName,ageMonths,ageInputValue,ageInputUnit,weightKg,heightCm,language,inputMode,confirmedAt,syncStatus,screeningFlag,screeningLabel`) and formula-injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`).

---

## Verification & Checks

```bash
npm run typecheck
npm test
npm run build
npm run build:server
npm audit
```

---

## Honest Limitations

- **Browser `SpeechRecognition` Availability & Connectivity:** Chromium Web Speech recognition sends audio to cloud ASR servers and generally fails offline; Telugu (`te-IN`) OS/browser accuracy varies across devices. Sample voice clips and typed fallback remain available offline.
- **OS-Synthesized Demo Audio Clips:** Bundled `.wav` sample clips under `public/samples/` were locally synthesized offline for deterministic no-mic demos.
- **No Clinical Assessment or Government Integration:** Makes no clinical classification, WHO Z-score calculation, or Poshan Tracker submission.
- **Legacy Antigravity Workflow Runbooks:** `.agents/workflows/verify.md` and `.agents/workflows/fresh-clone-test.md` are maintained as manual/agent verification runbooks.

---

## Project Documentation

- [Engineering & Agent Instructions](AGENTS.md)
- [Start Rules](.agents/rules/start-rules.md)
- [Product Requirements (PRD)](docs/PRD.md)
- [Technical Specification (SPEC)](docs/SPEC.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [Architecture Decisions & Open Questions](docs/DECISIONS.md)
- [Milestone Tracker](docs/PROGRESS.md)
- [Hackathon Submission Checklist](docs/SUBMISSION.md)
