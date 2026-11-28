# System Architecture — KaryaLoop

KaryaLoop is an offline-first Progressive Web App (React + TypeScript + Vite) paired with a lightweight Node/Express API and JSON-file persistence inside a **single Docker container** exposed on `3000:3000`.

---

## 1. High-Level Topology

```mermaid
flowchart TB
  subgraph Browser["Client Browser (PWA / Mobile-First)"]
    UI["Entry, Confirmation & Records UI\n(React + TypeScript + i18n)"]
    Voice["Voice Controller\n(Web Speech API + speechSynthesis\n+ Playable Sample Clips)"]
    Parser["Local Rule-Based Parser\n(te / hi / en; No Auto-Guess)"]
    DemoScreen["DEMO Screening Evaluator\n(Synthetic Non-Clinical UI Rules)"]
    Dexie["Dexie + IndexedDB\n(KaryaLoopDB; Confirmed Saves Only)"]
    SyncMgr["Sync Queue Manager\n(Partial-Batch Sync + Health Probe)"]
    SW["Service Worker\n(App Shell Cache; /api/* NetworkOnly)"]

    UI --> Voice
    Voice -->|"Live/Sample/Typed Transcript"| Parser
    Parser --> UI
    UI --> DemoScreen
    UI -->|"Explicit Confirm Only"| Dexie
    SyncMgr <--> Dexie
    SW -.->|"Caches static assets"| UI
  end

  subgraph Container["Single Docker Container (Port 3000:3000)"]
    Express["Node.js + Express Server"]
    Static["Built Vite Static Bundle (dist/)"]
    Health["GET /api/health\n(Backend Readiness Only)"]
    SyncAPI["POST /api/sync & GET /api/records"]
    ExtractAPI["Optional POST /api/extract\n(Server-side LLM; 'key not set' if unconfigured)"]
    Volume[("Docker Volume /app/data\nsynced-records.json")]

    Express --> Static
    Express --> Health
    Express --> SyncAPI
    Express --> ExtractAPI
    SyncAPI <-->|"Mutex + Atomic Write + Stale Guard"| Volume
  end

  Browser -->|"GET / (localhost:3000)"| Static
  SyncMgr -->|"HTTP JSON (When Backend Reachable)"| SyncAPI
  SyncMgr -->|"Backend readiness probe (NOT internet)"| Health
  UI -.->|"Optional M9 check"| ExtractAPI
```

---

## 2. Proposed Repository Structure

*(Target layout for M0–M9 implementation; not yet scaffolded during documentation phase.)*

```text
KaryaLoop/
├── AGENTS.md
├── .agents/
│   ├── rules/start-rules.md
│   └── workflows/
│       ├── verify.md
│       └── fresh-clone-test.md
├── docs/
│   ├── PRD.md
│   ├── SPEC.md
│   ├── ARCHITECTURE.md
│   ├── DECISIONS.md
│   ├── PROGRESS.md
│   ├── SUBMISSION.md
│   └── DOCUMENTATION_AUDIT.md
├── .env.example                 # Safe placeholders only (no .env committed)
├── .gitignore
├── Dockerfile                   # Multi-stage build: Vite frontend + Node/Express runtime
├── docker-compose.yml           # Exposes 3000:3000, mounts named volume for /app/data
├── package.json
├── tsconfig.json
├── vite.config.ts
├── public/
│   ├── manifest.webmanifest     # M9 PWA manifest
│   └── samples/                 # M3 bundled playable sample audio clips
├── src/                         # Frontend React + TypeScript application
│   ├── main.tsx
│   ├── App.tsx
│   ├── types/growth.ts          # Canonical GrowthRecord, Sync & API DTOs
│   ├── parser/                  # M2 multilingual rule-based parser & confirmation matcher
│   ├── voice/                   # M3–M4 Web Speech API, speechSynthesis, sample clip catalog
│   ├── storage/                 # M5 Dexie database, single-save guard & sync queue manager
│   ├── screening/               # M7 synthetic DEMO ONLY screening evaluator
│   ├── export/                  # M8 CSV builder (BOM + formula escape) & print helpers
│   ├── i18n/                    # M9 Telugu / Hindi / English UI dictionary
│   └── components/              # Entry form, transcript/clips, confirm modal, records/print views
├── server/                      # Node/Express backend (runs in same container)
│   ├── index.ts                 # Serves /api/* and built Vite static assets
│   ├── routes/                  # health.ts, sync.ts, records.ts, optional extract.ts
│   ├── validation/              # Strict finite/enum/ISO/age consistency validators
│   └── store/jsonStore.ts       # Mutex-guarded atomic JSON file store + stale check
└── tests/                       # Vitest unit & backend integration tests
```

---

## 3. Runtime Modes (Local Dev vs. Docker Production)

| Mode | Frontend | Backend | Port | Purpose |
|---|---|---|---|---|
| **Docker Production (`docker compose up --build`)** | Pre-built static assets in `dist/` served by Express | Node/Express (`server/index.ts`) | `3000:3000` (`http://localhost:3000`) | Mandatory judging & fresh-clone runtime |
| **Local Development** | Vite dev server (`vite`, hot reload) proxying `/api/*` → `localhost:3000` | Node/Express running locally on `3000` | `5173` (UI) + `3000` (API) | Rapid local iteration during M1–M9 |

---

## 4. Offline-First, Confirmation & Sync Data Flow

1. **Capture & Parse (100% Local Offline Guarantee):**
   - Worker captures input via Web Speech API (requires browser/cloud ASR connectivity), plays a bundled sample audio clip and clicks **Use Transcript**, types into the transcript box, or enters/edits form fields directly.
   - Local parser extracts `ParsedGrowthFields` synchronously. Ambiguous unlabeled numbers are **never** auto-assigned; missing/ambiguous fields route to `needs_review`.
2. **Confirmation-Before-Save & Storage Honesty (100% Local Offline Guarantee):**
   - Once all 4 fields are valid, worker enters `speaking_readback` (`speechSynthesis` with half-duplex mic stop and timeout fallback) → `awaiting_confirmation`.
   - Worker confirms (`Avunu` / `Haan` / `Yes` or tap button).
   - Synchronous ref lock (`savingLockRef.current = true` via `useRef`, paired with disabled UI state) is acquired **before** the first `await` around the session's `draftId` (UUID v4) so same-tick double-taps, StrictMode double-invocations, or voice+button races cannot create two records.
   - App runs `await db.records.put(record)` inside `try/catch/finally`, releasing `savingLockRef.current = false` after **both** success and failure. Only on resolved persistence does state enter `saved_local` (`syncStatus: "pending_sync"`) and rotate `draftId`. If IndexedDB rejects, state enters `save_error` and never claims saved: unedited retries keep the same `draftId` and existing confirmation (idempotent `put`), while any field edit clears prior confirmation and returns to `needs_review`.
3. **Separated Status Signals (No Conflation):**
   - **Browser Network Hint:** `navigator.onLine` + browser `online`/`offline` events (advisory only).
   - **Backend Readiness (`GET /api/health`):** Short-timeout (`3000ms`) probe proving the KaryaLoop Express API & JSON store are reachable (`backendStatus: 'reachable' | 'unreachable'`). Explicitly **NOT** proof of public internet access.
   - **Sync State:** Driven strictly by `POST /api/sync` responses and local queue counts (`pending_sync`, `syncing`, `synced`, `sync_failed`).
4. **Partial-Batch, Stale-Safe & Atomic Sync Queue (M6):**
   - Sync manager selects retry-eligible Dexie rows (`syncStatus === 'pending_sync'` OR (`syncStatus === 'sync_failed' && syncRetryable === true`)).
   - Marks rows `'syncing'`, sends `POST /api/sync` (max 100 per batch, `8000ms` timeout).
   - Server validates batch envelope (`400` if malformed), then under an in-process write mutex validates each item strictly (`Number.isFinite`, enums, calendar-valid `Z` UTC timestamps for years `0001–9999`, exact age conversion consistency, `isDemoData === true`), stages upserts, and enforces `STALE_RECORD` using canonical normalized `SyncRecordPayload` comparison (excluding `syncedAt`; strict finite-number equality; UTC millisecond equality).
   - **Atomic Persistence Guarantee:** Staged `'created'`/`'updated'` results are **never** emitted in `synced[]` until `writeAtomicJson` (`<file>.tmp` → `fs.rename`) succeeds. If atomic disk write fails, server preserves the existing JSON store and returns HTTP `500 STORAGE_WRITE_ERROR` with **no `synced[]` acknowledgements**, preserving `VALIDATION_ERROR` and `STALE_RECORD` failures as `retryable: false` and returning every otherwise-valid, unacknowledged record—including records previously classified as `duplicate`, as well as staged `created` and `updated` records—as `INTERNAL_ERROR` (`retryable: true`). Retrying is safe under existing UUID + canonical-payload idempotency rules (prior `duplicate` items resolve as `duplicate` and `created`/`updated` items persist cleanly).
   - Client reconciles `200 OK` and `500 STORAGE_WRITE_ERROR` results using `failure.id` with `batchRecords[failure.recordIndex]?.id` fallback when `failure.id` is `null`/invalid:
     - `200 OK` `response.synced[]` (`created`, `updated`, `duplicate`) → `syncStatus: 'synced'`, `syncedAt: response.serverTimestamp`, `lastSyncError: null`, `syncRetryable: true`.
     - `response.failed[]` → `syncStatus: 'sync_failed'`, `retryCount += 1`, `lastSyncError: item.message`, `lastSyncFailureCode: item.code`, `syncRetryable: item.retryable`. Records rejected as `STALE_RECORD` or `VALIDATION_ERROR` (`syncRetryable: false`) remain non-retryable until locally inspected/edited (bumping `updatedAt` and setting `pending_sync`).
   - Network timeouts or bare `5xx` errors without `failed[]` mark batch items `'sync_failed'` with `lastSyncFailureCode: 'INTERNAL_ERROR'`, `syncRetryable: true`, and `retryCount += 1`.

---

## 5. PWA Service Worker Caching Strategy (M9)

- **App Shell & Static Assets (`index.html`, JS/CSS bundles, `/samples/*`, icons):** Cached for offline boot (`StaleWhileRevalidate` or Vite PWA precache).
- **API Routes (`/api/*`):** Strictly **`NetworkOnly`**. Service Worker MUST NEVER cache `/api/health`, `/api/sync`, `/api/records`, or `/api/extract` so backend probes and sync calls never receive stale cached responses.

---

## 6. Security, Privacy & Hygiene Design

- **Synthetic Demo Records Only:** Synthetic demo child records (`isDemoData: true`) are explicitly allowed; real children's PII or health data is strictly prohibited in UI, git, and tests.
- **Secret Isolation:** Optional `LLM_API_KEY` exists only in server-side `process.env` (never `VITE_*`). When absent, server never attempts outbound paid calls and cleanly reports `"key not set"`.
- **Input & Export Safety:** Express enforces strict batch envelope (`400`) and per-record (`failed[]`) validation before JSON store persistence. CSV exports serialize explicit `ageMonths,ageInputValue,ageInputUnit` and sanitize formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **Container Data Isolation:** `docker-compose.yml` mounts a named Docker volume (e.g., `karyaloop_data:/app/data`) rather than committing `data/*.json` into git.
