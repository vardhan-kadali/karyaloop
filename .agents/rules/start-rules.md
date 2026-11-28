# Start Rules — KaryaLoop Mandatory Constraints

These rules are **non-negotiable** for every task in this repository. Violating any rule fails milestone verification.

---

## 1. Hackathon & Repository Compliance
- **Public Repository & Originality:** Maintain clean public-ready source code authored originally during this hackathon.
- **Substantial Original Implementation:** Target at least ~300+ lines of meaningful, well-tested original application code across frontend, parser, storage, and backend (excluding generated lockfiles/assets).
- **No Unrequested Scope:** Strictly refuse features in the `DO NOT BUILD` list (`login/auth`, `real patient data`, `Poshan Tracker integration`, `attendance`, `complex dashboards`, or external paid services).

## 2. Container & Startup Rules
- **Single Command Boot:** `docker compose up --build` MUST build and start the complete KaryaLoop application cleanly.
- **Fixed Port Mapping:** `docker-compose.yml` MUST expose `3000:3000`.
- **Main UI on Root URL:** `http://localhost:3000` MUST render the actual main KaryaLoop application screen (never a generic API JSON placeholder or 404).
- **Zero-`.env` Startup:** The application MUST build, start, and run its full core workflow with **no `.env` file** and **no API keys** configured.
- **Volume Persistence:** M6 server sync JSON storage MUST persist inside a named Docker volume so synced demo records survive container restarts.

## 3. Secrets, Environment & Optional APIs
- **Never Commit Secrets:** Never commit `.env`, API keys, tokens, or credentials to git. Ensure `.gitignore` ignores `.env` and runtime data files.
- **Provide `.env.example`:** Include `.env.example` with safe placeholder keys and comments only.
- **Explicit `"key not set"` Behavior:** Any optional API-dependent feature (such as optional LLM extraction) MUST remain non-blocking and MUST explicitly display `"key not set"` in UI/status when credentials are absent.
- **No Client-Side Secret Exposure:** Never pass API keys through Vite `VITE_*` environment variables. Optional LLM calls belong exclusively behind the Node/Express backend.
- **No Paid or Mandatory External Services:** Do not silently add paid APIs, external databases, or cloud dependencies required for startup or core flows.

## 4. Safety, Medical, Data & Voice Rules
- **Synthetic Demo Records Only:** Synthetic demo child records (`isDemoData: true`) ARE permitted for testing and demos; real children's personal data (PII) or real clinical/health records MUST NEVER be stored, seeded, or committed.
- **No Invented Medical Thresholds or Claims:** Do not invent, copy unverified values, or imply WHO Z-scores, diagnoses, or clinical classifications. M7 screening alerts MUST use clearly labeled synthetic `DEMO ONLY — NOT FOR CLINICAL USE` rules only.
- **No Unverified News/Evidence Claims:** Never fabricate statistics, news citations, or clinical efficacy claims in docs, UI copy, or `README.md`.
- **Confirmation, Storage & Parser Integrity:**
  - Never auto-assign ambiguous, unlabeled measurement numbers; prompt the worker to correct missing fields.
  - Enforce `validate -> read back -> explicit confirmation -> single save` before writing to Dexie; prevent duplicate saves.
  - Never claim a record was saved if IndexedDB fails.
  - Never treat `GET /api/health` as proof of public internet access; separate browser network hint, backend reachability, and sync outcomes.
- **Voice Implementation Discipline:**
  - Never attempt to feed bundled audio files into browser `SpeechRecognition`. Sample voice clips must pair playable audio with matching transcripts and a UI button to populate the transcript directly.
  - Always gate mic capture during `speechSynthesis` read-back and provide UI button alternatives for confirmation (`Avunu` / `Kaadu` / `Haan` / `Nahi` / `Yes` / `No`).

## 5. Verification Before Reporting Done
- Run typechecking, Vitest tests, production build, and Docker verification per [.agents/workflows/verify.md](../workflows/verify.md) after the final edit.
- Do not report any check as passing unless observed passing after your last change.
