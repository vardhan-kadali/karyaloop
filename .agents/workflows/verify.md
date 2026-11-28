# Workflow: Verify Milestone & Repository Health

> **Antigravity Compatibility Note:** This file lives at the explicitly requested `.agents/workflows/verify.md` path. In newer Antigravity builds, `.agents/workflows/*.md` is considered legacy in favor of `.agents/skills/<name>/SKILL.md`, so automatic execution as an Antigravity slash command (`/verify`) is **not guaranteed**. Execute these steps directly as a checklist/runbook.

Run this workflow after completing code changes for any milestone (`M0`–`M10`) and before updating `docs/PROGRESS.md`.

---

## Step 1: Hygiene & Rule Compliance Check
1. Confirm **no `.env` file** or secret tokens are staged/tracked:
   ```bash
   git status
   ```
2. Confirm `.env.example` exists (once initialized in M0+) and contains placeholders only (no real keys).
3. Confirm no `VITE_` env variable references an API key or secret.
4. Confirm synthetic demo data only—no real child PII, clinical diagnoses, WHO Z-score claims, or fabricated news statistics in code, fixtures, or docs.

## Step 2: Static Checks & Automated Tests (Post-M1/M2+)
Run inside project root (adapt exact package scripts once `package.json` exists):
1. TypeScript check:
   ```bash
   npx tsc --noEmit
   ```
2. Vitest unit & integration suite:
   ```bash
   npx vitest run
   ```
3. Production frontend build:
   ```bash
   npm run build
   ```
Verify zero errors and zero skipped/relaxed assertions.

## Step 3: Zero-`.env` Docker Build & Startup Check
1. Ensure no `.env` file is present (or temporarily confirm startup without it).
2. Build and start in detached mode:
   ```bash
   docker compose up --build -d
   ```
3. Wait for container readiness, then inspect logs:
   ```bash
   docker compose logs --tail=50
   ```
4. Verify main UI is served on `http://localhost:3000`:
   - HTTP status `200` on `GET http://localhost:3000/` returning the HTML app shell (not JSON or error page).
5. Verify `/api/health`:
   ```bash
   curl -s http://localhost:3000/api/health
   ```
   Confirm JSON includes `"status": "ok"` and `"llm": { "configured": false, "status": "key not set" }` when no `LLM_API_KEY` is set. Remember `/api/health` proves backend readiness only, not internet access.

## Step 4: Milestone-Specific Functional Smoke Checks
- **M2+ (Parser):** Confirm unit tests cover Telugu, Hindi, English, bounded `0–240` composition (`>= 241` rejected to `needs_review`), enumerated Telugu half-unit forms, unsupported dialect fallback, strict no-guess handling (`unassignedNumbers[]` with zero auto-assignment), exact fractional-year age rounding, and `Avunu`/`Kaadu`/`Haan`/`Nahi`/`Yes`/`No` variants.
- **M3+ (Voice & Samples):** Confirm playable sample clips populate transcript cleanly via the **Use Transcript** button (without routing audio files into `SpeechRecognition`) and typed fallback works.
- **M4+ (Confirmation):** Confirm typed transcript and direct form edits pass through `validate -> speaking_readback -> awaiting_confirmation -> explicit confirm -> saving` (zero unconfirmed saves), half-duplex mic echo gating works, TTS watchdog handles missing voices, synchronous `useRef` saving lock prevents same-tick duplicates and releases in `finally` after both success and failure.
- **M5+ (Offline Dexie & Status Signals):** Confirm records persist across browser reload while offline (`DevTools -> Offline`), simulated IndexedDB failure triggers `save_error` without claiming saved (allowing unedited retry on same `draftId` while field edit resets confirmation), and UI separates Browser Network Hint from Backend Readiness (`/api/health`).
- **M6+ (Sync, Validation & Stale Guard):**
  - Malformed batch (`missing batchId` or empty `records`) returns `400 INVALID_BATCH` and writes zero records.
  - Valid batch with 1 valid + 1 invalid record (e.g., missing/invalid `id`, `NaN`, bad enum, calendar-invalid `2026-02-29T00:00:00Z` / year `0000` / non-`Z` offset, or mismatched fractional-year `ageMonths`) returns `200 OK` partial batch (`1` in `synced[]`, `1` in `failed[]` with `recordIndex`, nullable `id`, and `retryable: false`).
  - Resending identical canonical payload `(id, updatedAt)` returns `status: "duplicate"` without creating duplicates; sending older `updatedAt` or equal `updatedAt` with modified canonical payload (strict finite numbers, excluding `syncedAt`) returns `STALE_RECORD` (`retryable: false`) without overwriting newer server data.
  - Mocked atomic JSON write failure returns HTTP `500 STORAGE_WRITE_ERROR` with **no `synced[]` acknowledgements**, preserving `VALIDATION_ERROR` and `STALE_RECORD` failures as `retryable: false` while returning every otherwise-valid, unacknowledged record—including records previously classified as `duplicate`, as well as staged `created` and `updated` records—as `INTERNAL_ERROR` (`retryable: true`); confirm retry remains safe and idempotent (prior `duplicate` items resolve as `status: "duplicate"`, `created`/`updated` persist cleanly, and the prior JSON file stayed untouched on failure).
  - Restart container (`docker compose restart`) and confirm `GET /api/records` still retains synced demo records from the JSON-file Docker volume.
- **M7+ (DEMO Alert):** Confirm alert badge and print/CSV note clearly display `DEMO ONLY — NOT FOR CLINICAL USE` without diagnoses, clinical classifications, or WHO thresholds.
- **M8+ (Search, Print, CSV):** Verify search filtering, `@media print` preview, and CSV download (`ageMonths,ageInputValue,ageInputUnit` columns, UTF-8 BOM, and formula-injection escaping).
- **M9+ (i18n, LLM, PWA):** Confirm `te`/`hi`/`en` label switch, `"key not set"` visible in UI when `LLM_API_KEY` is absent, and Service Worker caches shell while keeping `/api/*` `NetworkOnly`.

## Step 5: Teardown (When Finished)
```bash
docker compose down
```
Only use `docker compose down -v` when intentionally clearing the persisted sync volume for a clean test.
