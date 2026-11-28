# Workflow: Fresh-Clone Clean-Room Test (M10)

> **Antigravity Compatibility Note:** This file lives at the explicitly requested `.agents/workflows/fresh-clone-test.md` path. In newer Antigravity builds, `.agents/workflows/*.md` is considered legacy in favor of `.agents/skills/<name>/SKILL.md`, so automatic execution as an Antigravity slash command (`/fresh-clone-test`) is **not guaranteed**. Execute these steps directly as a manual/agent runbook for M10.

This workflow simulates a hackathon judge cloning the public GitHub repository onto a clean machine with zero pre-existing `.env`, `node_modules`, or local cache.

---

## Step 1: Clean Clone into Isolated Directory
1. Create a fresh temporary clone directory outside the working tree:
   ```bash
   git clone <PUBLIC_REPO_URL> karyaloop-clean-test
   cd karyaloop-clean-test
   ```
2. Verify repository hygiene immediately after clone:
   - Confirm **no `.env` file** exists in the cloned directory.
   - Confirm **no `node_modules/`**, **no `dist/`**, and **no persisted `data/*.json` files** are tracked in git.
   - Confirm `.env.example` exists and contains placeholder values only.
   - Run a quick secret scan across tracked files (`git grep -E "(sk-|AIza|API_KEY=.+)"` should find only empty placeholders or test patterns, zero real secrets).

## Step 2: Verify Code Volume & Tests (Optional Pre-Docker Check)
If Node.js is installed locally:
```bash
npm ci
npx tsc --noEmit
npx vitest run
```
Verify original source code line count meets the ~300+ LOC hackathon threshold (excluding `node_modules`, `dist`, lockfiles, and binary assets).

## Step 3: Build & Start via Docker Compose (`3000:3000`)
Without creating `.env` or setting any API key:
```bash
docker compose up --build -d
```
Verify:
1. Build succeeds cleanly with zero manual pre-steps.
2. Port `3000:3000` is bound and listening.
3. `http://localhost:3000` renders the **actual main KaryaLoop application screen** with synthetic-demo notice (not a blank page or JSON placeholder).
4. `GET http://localhost:3000/api/health` returns `200 OK` with `"status": "ok"` and `"llm": { "configured": false, "status": "key not set" }`.

## Step 4: End-to-End Clean-Room Functional Walkthrough
Execute in a clean browser profile (Incognito/Private window) at `http://localhost:3000`:
1. **Language & Initial Screen:** Verify mobile-first entry UI loads; test switching UI labels (`English`, `తెలుగు`, `हिन्दी`). Verify Browser Network Hint and Backend Sync Server status appear cleanly separated.
2. **Optional LLM Check:** Verify optional LLM extraction status clearly shows `"key not set"` and does not block normal usage.
3. **Sample Clip + Parser + Strict Confirmation-Before-Save:**
   - Play a sample voice clip and click the **Use Transcript** button.
   - Confirm ambiguous unlabeled numbers (tested via typed input, e.g., `"Raju 3 12 92"`) are **not** auto-assigned and prompt review instead.
   - Proceed through read-back & explicit confirm (`Avunu` / `Haan` / `Yes` or tap Confirm button), verifying **no** local record is saved before confirmation and **exactly one** record is saved on confirm.
4. **Offline Guarantees (Dexie/IndexedDB):**
   - Switch browser DevTools Network tab to **Offline** (blocking backend reachability too).
   - Confirm Browser Network Hint and Backend Readiness both show unreachable/offline.
   - Enter and confirm a second synthetic child record via typed transcript fallback.
   - Verify search, print preview, and CSV export work while offline.
   - Reload the page while still offline (`F5`); verify PWA shell loads and both records remain in Dexie (`pending_sync`).
5. **Reconnect, Partial-Batch & Stale-Safe Sync:**
   - Restore browser network to **Online** (backend reachable).
   - Trigger auto-sync or click **Sync Now**; verify `POST /api/sync` succeeds and records transition to `synced`.
   - Restart Docker container (`docker compose restart`) and verify `GET /api/records` still returns the synced synthetic records from the JSON-file Docker volume.
   - Verify API robustness via curl/test checks:
     - Malformed batch returns `400 INVALID_BATCH`.
     - Duplicate resend (`same id + updatedAt`) returns `status: "duplicate"` without duplicating records.
     - Stale resend (`older updatedAt` or `equal updatedAt` with modified payload) returns `STALE_RECORD` (`retryable: false`) and does **not** overwrite newer server data.
6. **DEMO Screening Alert, Search, Print & CSV:**
   - Verify any triggered alert displays `DEMO ONLY — NOT FOR CLINICAL USE` (zero clinical classification or WHO claims).
   - Search records by synthetic child name.
   - Open print preview (`Ctrl+P`) to verify Anganwadi register layout and DEMO banner.
   - Export CSV and verify UTF-8 BOM, `ageMonths,ageInputValue,ageInputUnit` columns, and formula-injection escaping.

## Step 5: Clean Teardown
```bash
docker compose down -v
cd ..
rm -rf karyaloop-clean-test
```
Record pass/fail evidence and date in `docs/PROGRESS.md` and `docs/SUBMISSION.md`.
