# Hackathon Submission Checklist — KaryaLoop

**Hackathon:** "India Runs on Voice" by Scaler x Wispr Flow  
**Project:** KaryaLoop — *"Speak once. Works offline. Syncs later."*

---

## 1. Mandatory Start Rules Verification

Check every box before final submission:

- [ ] Public GitHub repository accessible with clean commit history and MIT/chosen open-source license.
- [ ] Original code written during this hackathon (`>= ~300` lines of original TypeScript/React/Node/Vitest code).
- [ ] `docker compose up --build` builds and starts the complete application cleanly.
- [ ] `docker-compose.yml` maps port `3000:3000`.
- [ ] `http://localhost:3000` displays the actual main KaryaLoop application screen immediately.
- [ ] Application starts and runs core workflows **without `.env`** and **without API keys**.
- [ ] Optional API-dependent features (optional LLM extraction) explicitly display `"key not set"` when credentials are absent.
- [ ] `.env.example` exists with safe placeholder variables only (`PORT`, `DATA_FILE_PATH`, `LLM_API_KEY=`, etc.).
- [ ] Zero secrets, API keys, `.env` files, or real children's PII/health data committed to git (synthetic demo records only).
- [ ] Zero silent paid services or mandatory external dependencies introduced.

---

## 2. Three-Minute Demo Storyboard

1. **Hook & Zero-Config Boot (0:00–0:30):** Rural/tribal Anganwadi workers in Andhra Pradesh juggle paper registers and unreliable connectivity. Show `http://localhost:3000` running cleanly from `docker compose up --build` without `.env`, showing `"key not set"` on optional LLM extraction and separated Browser Network / Backend Sync Server status indicators.
2. **Voice / Sample Clip Capture & Strict Local Parsing (0:30–1:15):**
   - Switch UI labels (`English` / `తెలుగు` / `हिन्दी`).
   - Play a bundled Telugu/code-switched sample voice clip and click **Use Transcript** (and optionally show live Web Speech API mic if internet is available).
   - Highlight instant local rule-based extraction (`childName`, `ageMonths` / `ageInputValue` + `ageInputUnit`, `weightKg`, `heightCm`), noting that ambiguous unlabeled numbers route to review rather than guessing.
3. **Spoken Read-Back & Confirmation-Before-Save (1:15–1:45):**
   - App reads back validated fields via `speechSynthesis`.
   - Confirm via `Avunu` / `Haan` / `Yes` (or tap button), saving **one** synthetic demo record locally into Dexie.
4. **Offline Guarantees & "Works Offline. Syncs Later." (1:45–2:30):**
   - Toggle browser DevTools to **Offline** (making backend unreachable too) → Browser & Backend status indicators update accurately; entry, parsing, confirmation, local save, search, print, and CSV still work 100% offline.
   - Enter and confirm a second synthetic entry via typed transcript fallback and reload offline (`F5`) → PWA shell & Dexie records persist safely as `pending_sync`.
   - Restore Online / reachable backend → auto-sync (or **Sync Now**) sends batch to `POST /api/sync` with partial-batch reconciliation and stale-update protection → persisted in JSON-file Docker volume (`GET /api/records`).
5. **DEMO Alert, Search, Print & CSV + Honest Limitations (2:30–3:00):**
   - Show clearly labeled `DEMO ONLY — NOT FOR CLINICAL USE` alert (purely synthetic UI demo, zero clinical/WHO claims).
   - Filter records, preview printable Anganwadi register, export UTF-8 BOM CSV (`ageMonths`, `ageInputValue`, `ageInputUnit`).
   - Close with honest limitations (browser Web Speech API requires internet; Telugu ASR reliability varies; `/api/health` proves backend readiness, not internet; no Poshan Tracker integration; synthetic DEMO screening only).

---

## 3. Pre-Submission Code & Repo Hygiene Audit

Run before tagging final submission commit:

1. Run full [.agents/workflows/fresh-clone-test.md](../.agents/workflows/fresh-clone-test.md) in a clean clone.
2. Verify Vitest suite passes (`npx vitest run`) with zero skipped tests.
3. Verify original LOC count (`src/`, `server/`, `tests/`) exceeds ~300 lines cleanly.
4. Verify `README.md` documents:
   - Exact startup command (`docker compose up --build` → `http://localhost:3000`)
   - Offline guarantees vs backend reachability vs public internet requirements
   - Sample voice clips & typed fallback guide
   - Optional LLM `.env.example` setup & `"key not set"` behavior
   - Honest limitations & non-clinical synthetic `DEMO ONLY` disclaimer
5. Double-check no fabricated WHO thresholds, clinical classifications, unverified news statistics, or real child PII exist anywhere in git history.
