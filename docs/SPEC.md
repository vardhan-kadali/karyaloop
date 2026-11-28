# Technical Specification (SPEC) — KaryaLoop

This specification defines canonical data schemas, offline/connectivity boundaries, parser rules, voice/typed confirmation state transitions, Express API contracts, `DEMO ONLY` screening constraints, export formats, error handling, and testing requirements. All implementation milestones (`M0`–`M10`) MUST conform to these contracts.

---

## 1. Canonical Data Schemas

### 1.1 Supported Languages, Statuses & Enums
```ts
export type AppLanguage = 'en' | 'te' | 'hi';
export type InputMode = 'voice' | 'sample_clip' | 'typed';
export type AgeUnit = 'years' | 'months';
export type SyncStatus = 'pending_sync' | 'syncing' | 'synced' | 'sync_failed';
export type SyncFailureCode = 'VALIDATION_ERROR' | 'STALE_RECORD' | 'INTERNAL_ERROR';
export type ScreeningFlag = 'demo_ok' | 'demo_review' | 'unscreened';

export type BrowserNetworkStatus = 'online' | 'offline'; // Advisory hint from navigator.onLine
export type BackendStatus = 'checking' | 'reachable' | 'unreachable'; // From GET /api/health (NOT internet)
```

### 1.2 `GrowthRecord` (Dexie `records` table & Sync DTOs)
Synthetic/fictional demo child records (`isDemoData: true`) are explicitly permitted for prototype testing and demonstrations; real children's PII or real clinical/health data MUST NEVER be stored. Every local record is created **only after explicit worker confirmation**.

```ts
export interface GrowthRecord {
  id: string;                             // UUID v4 generated client-side (draftId); idempotency key
  childName: string;                      // Synthetic demo name (trimmed 1..80 chars)
  ageMonths: number;                      // Canonical age in months (> 0, <= 240; finite)
  ageInputValue: number;                  // Entered/spoken value (> 0; finite)
  ageInputUnit: AgeUnit;                  // 'years' | 'months'
  weightKg: number;                       // Weight in kg (> 0, <= 100; finite)
  heightCm: number;                       // Height in cm (> 0, <= 220; finite)
  language: AppLanguage;                  // 'en' | 'te' | 'hi'
  inputMode: InputMode;                   // 'voice' | 'sample_clip' | 'typed'
  rawTranscript: string;                  // Raw transcript ("" if entered purely via form fields; <= 2000 chars)
  confirmationMethod: 'voice' | 'button';
  confirmationKeyword: string | null;     // e.g., "Avunu", "Haan", "Yes", or null for button
  confirmedAt: string;                    // Calendar-valid UTC Z-format ISO-8601 timestamp
  screeningFlag: ScreeningFlag;           // 'unscreened' pre-M7; 'demo_ok' | 'demo_review' in M7+
  screeningLabel: string;                 // Must include "DEMO ONLY" when screened; max 200 chars
  syncStatus: SyncStatus;
  retryCount: number;                     // Integer >= 0
  lastSyncError: string | null;
  lastSyncFailureCode: SyncFailureCode | null;
  syncRetryable: boolean;                 // false for STALE_RECORD / VALIDATION_ERROR until locally edited
  createdAt: string;                      // Calendar-valid UTC Z-format ISO-8601 timestamp
  updatedAt: string;                      // Calendar-valid UTC Z-format ISO-8601 timestamp (>= createdAt)
  syncedAt: string | null;                // Server UTC Z-format ISO-8601 timestamp on successful sync
  isDemoData: true;                       // Literal flag denoting synthetic prototype data only
}

/** Subset transmitted from Dexie client to POST /api/sync (omits local queue/retry fields). */
export type SyncRecordPayload = Omit<
  GrowthRecord,
  'syncStatus' | 'retryCount' | 'lastSyncError' | 'lastSyncFailureCode' | 'syncRetryable' | 'syncedAt'
>;

/** Record shape persisted in the server JSON store (/app/data/synced-records.json). */
export interface ServerGrowthRecord extends SyncRecordPayload {
  syncedAt: string;                       // Server-managed UTC Z-format ISO-8601 timestamp
}
```
> **Pre-M7 Note:** Records saved during M5–M6 (before M7 exists) store `screeningFlag: 'unscreened'` and `screeningLabel: 'DEMO ONLY — NOT SCREENED'`.

### 1.3 `ParsedGrowthFields` (Ephemeral Parser Output)
```ts
export type GrowthFieldKey = 'childName' | 'ageMonths' | 'weightKg' | 'heightCm';

export interface ParsedGrowthFields {
  childName: string | null;
  ageMonths: number | null;
  ageInputValue: number | null;
  ageInputUnit: AgeUnit | null;
  weightKg: number | null;
  heightCm: number | null;
  unassignedNumbers: number[];            // Ambiguous/unlabeled numeric tokens NEVER auto-assigned
  detectedLanguage: AppLanguage | 'mixed';
  confidence: 'high' | 'partial' | 'low';
  missingFields: GrowthFieldKey[];
  warnings: string[];
  parserSource: 'rule_based' | 'llm_optional';
}
```

### 1.4 `SampleVoiceClip` (M3 Bundled Asset Definition)
```ts
export interface SampleVoiceClip {
  id: string;                             // e.g., 'sample-te-01'
  label: string;                          // Display title (e.g., "Telugu Sample 1 — Ananya Demo")
  language: AppLanguage;
  audioUrl: string;                       // Static asset under /samples/*.wav (or .mp3/.ogg)
  transcript: string;                     // Matching realistic synthetic transcript
  notes: string;                          // Demo scenario note
}
```
> **Rule:** **Play** plays `audioUrl` via `<audio>`; **Use Transcript** populates the transcript box directly. **Never** feed audio files into `SpeechRecognition`.

### 1.5 Dexie Database (`KaryaLoopDB`)
- **Database Name:** `KaryaLoopDB`
- **Version 1 Store:**
  - `records`: `'id, syncStatus, syncRetryable, screeningFlag, language, createdAt, updatedAt, childName'`

---

## 2. Offline Guarantees vs. Connectivity & Backend Signals

The UI and sync engine MUST separate these three distinct concepts:

| Signal | Mechanism | What It Proves | What It Does **NOT** Prove |
|---|---|---|---|
| **Browser Network Hint** | `navigator.onLine` + `online`/`offline` events | OS/browser network interface state (`online` / `offline`) | Does NOT prove backend reachability or public internet access |
| **Backend Readiness** | `GET /api/health` (`3000ms` timeout, `NetworkOnly`) | KaryaLoop Express server & JSON store are reachable (`reachable` / `unreachable`) | Does **NOT** prove public internet access (succeeds locally on `localhost:3000` even offline) |
| **Sync Outcome** | `POST /api/sync` response (`synced[]` / `failed[]` / `500`) | Specific record IDs persisted safely in Docker-volume JSON file | Does not apply to records rejected in `failed[]` or uncommitted on `500` |

### Capability Availability Matrix
- **100% Offline Guaranteed (once loaded / PWA-cached in M9):**
  - Mobile-first entry form & typed transcript input
  - Bundled sample clip playback & **Use Transcript** population
  - Local multilingual rule-based parser (`te`, `hi`, `en`) & validation
  - Read-back (when OS TTS voice exists, with timeout/missing-voice fallback) & tap confirmation
  - Synthetic `DEMO ONLY` rule evaluation (M7)
  - Dexie/IndexedDB local saving, search/filter, printable register (`@media print`), and CSV export
- **Requires Reachable Backend:** `GET /api/health`, `POST /api/sync`, `GET /api/records`, optional `POST /api/extract`
- **Typically Requires Public Internet:** Live browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) and optional external LLM extraction (`POST /api/extract` when `LLM_API_KEY` is configured).

---

## 3. Multilingual Rule-Based Parser Specification (M2)

The rule-based parser MUST run 100% locally in TypeScript with zero network calls and deterministic behavior.

### 3.1 Normalization Pipeline
1. Unicode normalize (`NFKC`) and trim/collapse repeated whitespace.
2. Map Telugu Unicode digits (`౦`–`౯`) and Devanagari digits (`०`–`९`) to ASCII `0`–`9`.
3. Normalize explicit decimal phrases (`"point"` / `"dashamlav"` / `"dot"` between digits → `.`).
4. Lowercase Latin tokens while formatting Latin `childName` as Title Case and preserving Telugu/Devanagari scripts verbatim.

### 3.2 Supported Number Forms, Bounded `0–240` Algorithms & Explicit Limitations
All verbal number parsing is explicitly bounded to the domain-safe **`0–240`** range (covering `ageMonths <= 240`, `heightCm <= 220`, `weightKg <= 100`). **Unrestricted `100+` parsing is explicitly NOT claimed; values `>= 241` or `thousand`+ remain unparsed and route to `needs_review`.**

1. **English (`0–240` Composition Algorithm):**
   - **Lexicon:** Units `0–19` (`zero`..`nineteen`); tens `20–90` (`twenty`..`ninety`).
   - **`0–99`:** Unit token (`0–19`) OR `tens` + optional `1–9` unit (spaced or hyphenated: `twenty four`, `twenty-four`).
   - **`100–240`:** Match `(optional multiplier: 'one' [1] | 'two' [2]) + 'hundred' + optional 'and' + optional remainder (1–99)` (multiplier defaults to `1` when omitted, e.g., `hundred twelve` → `112`; `one hundred and five` → `105`; `two hundred ten` → `210`; `two hundred forty` → `240`).
   - **Boundary Enforcement:** Reject/leave unparsed if `multiplier * 100 + remainder > 240`.
2. **Telugu (`0–240` Composition Algorithm & Half-Units, Latin & Unicode):**
   - **Units `0–19`:** `okati`/`ఒకటి` (`1`), `rendu`/`రెండు` (`2`), `moodu`/`మూడు` (`3`), `nalugu`/`నాలుగు` (`4`), `aidu`/`ఐదు` (`5`), `aaru`/`ఆరు` (`6`), `edu`/`ఏడు` (`7`), `enimidi`/`ఎనిమిది` (`8`), `tommidi`/`తొమ్మిది` (`9`), `padi`/`పది` (`10`), `padakondu`/`పదకొండు` (`11`), `pannendu`/`పన్నెండు` (`12`), `padamoodu`/`పదమూడు` (`13`), `padanalugu`/`పదునాలుగు` (`14`), `padihenu`/`పదిహేను` (`15`), `padahaaru`/`పదహారు` (`16`), `padihedu`/`పదిహేడు` (`17`), `paddhenimidi`/`పద్దెనిమిది` (`18`), `pandommidi`/`పందొమ్మిది` (`19`).
   - **Tens `20–90`:** `iravai`/`ఇరవై` (`20`), `muppai`/`ముప్పై` (`30`), `nalabhai`/`నలభై` (`40`), `yabhai`/`యాభై` (`50`), `aravai`/`అరవై` (`60`), `debbai`/`డెబ్బై` (`70`), `enabhai`/`ఎనభై` (`80`), `tombhai`/`తొంభై` (`90`).
   - **`21–99`:** Adjacent `tens` + `1–9` unit (`iravai okati` → `21`, `muppai aidu` → `35`, `tombhai rendu` → `92`).
   - **`100–240`:**
     - **`100–199`:** `(optional 'okati'/'ఒకటి') + ('vanda'/'noota'/'వంద'/'నూట') + optional (1–99)` → `100 + remainder` (`vanda` → `100`, `vanda padi` → `110`, `noota iravai` → `120`, `నూట ఎనభై` → `180`).
     - **`200` (exact):** `('rendu' | 'రెండు') + ('vandalu' | 'వందలు')` with no trailing remainder → `200` (`rendu vandalu` / `రెండు వందలు`).
     - **`201–240` (strict oblique remainder grammar):** `('rendu' | 'రెండు') + ('vandala' | 'వందల') + <Telugu 1..40>`, where `<Telugu 1..40>` is strictly:
       - `units(1–19)` (`okati`..`pandommidi` / `ఒకటి`..`పందొమ్మిది`), OR
       - `tens(20, 30, 40)` (`iravai`/`ఇరవై`, `muppai`/`ముప్పై`, `nalabhai`/`నలభై`), OR
       - `tens(20, 30) + units(1–9)` (`iravai okati`..`muppai tommidi`).
       - Examples: `rendu vandala okati` / `రెండు వందల ఒకటి` → `201`, `rendu vandala iravai okati` / `రెండు వందల ఇరవై ఒకటి` → `221`, `rendu vandala muppai aidu` / `రెండు వందల ముప్పై ఐదు` → `235`, `rendu vandala nalabhai` / `రెండు వందల నలభై` → `240`.
       - Undocumented compositions (e.g., singular `rendu vanda`, `rendu vandalu <remainder>`, `rendu vandala nalabhai okati` = `241`) MUST NOT be silently accepted; they remain unparsed and route to `needs_review`.
   - **Supported Telugu Half-Unit Forms (`+0.5`):**
     - **Fused Latin stems (`1.5–12.5`):** `okatinara` (`1.5`), `rendunnara` (`2.5`), `moodunnara` (`3.5`), `nalugunnara` (`4.5`), `aidunnara` (`5.5`), `aarunnara` (`6.5`), `edunnara` (`7.5`), `enimidinnara` (`8.5`), `tommidinnara` (`9.5`), `padinara` (`10.5`), `padakondunnara` (`11.5`), `pannendunnara` (`12.5`).
     - **Fused Unicode stems (`1.5–12.5`):** `ఒకటిన్నర` (`1.5`), `రెండున్నర` (`2.5`), `మూడున్నర` (`3.5`), `నాలుగున్నర` (`4.5`), `ఐదున్నర` (`5.5`), `ఆరున్నర` (`6.5`), `ఏడున్నర` (`7.5`), `ఎనిమిదిన్నర` (`8.5`), `తొమ్మిదిన్నర` (`9.5`), `పదిన్నర` (`10.5`), `పదకొండున్నర` (`11.5`), `పన్నెండున్నర` (`12.5`).
     - **Spaced suffix (`1.5–20.5`):** `<supported Telugu unit/ten 1..20 or digit 1..20> + ('nara' | 'న్నర')` (`moodu nara` → `3.5`, `padakondu nara` / `పదకొండు న్నర` / `11 nara` → `11.5`, `iravai nara` → `20.5`).
     - **Explicit Half-Unit Exclusions:** Fused stems `> 12.5` (e.g., `13.5–20.5` fused without a space) and any half-unit `> 20.5` are **explicitly unsupported** and route to `needs_review`.
3. **Hindi (`0–240` Explicit Enumerated Vocabulary & Bounded `sau` Composition, Latin & Devanagari):**
   - Because Hindi `1–99` words are largely non-compositional/irregular, **complete `0–100` verbal coverage is NOT claimed**. Only the explicitly enumerated vocabulary below is recognized verbally; any unlisted Hindi number word routes to `needs_review` (while ASCII `0–9` and Devanagari `०–९` digits parse across `0–240`).
   - **Enumerated `0–20` Vocabulary (Complete):**
     - `0`: `shunya`, `zero`, `शून्य`
     - `1`: `ek`, `एक`
     - `2`: `do`, `दो`
     - `3`: `teen`, `तीन`
     - `4`: `chaar`, `char`, `चार`
     - `5`: `paanch`, `panch`, `पांच`, `पाँच`
     - `6`: `chhah`, `che`, `chhe`, `छह`, `छे`
     - `7`: `saat`, `सात`
     - `8`: `aath`, `ath`, `आठ`
     - `9`: `nau`, `नौ`
     - `10`: `das`, `दस`
     - `11`: `gyarah`, `ग्यारह`
     - `12`: `barah`, `बारह`
     - `13`: `terah`, `तेरह`
     - `14`: `chaudah`, `चौदह`
     - `15`: `pandrah`, `पंद्रह`
     - `16`: `solah`, `सोलह`
     - `17`: `satrah`, `सत्रह`
     - `18`: `atharah`, `अठारह`
     - `19`: `unnees`, `unnis`, `उन्नीस`
     - `20`: `bees`, `बीस`
   - **Enumerated Multiples of 5 (`25–100`):**
     - `25`: `pachchees`, `pachees`, `पच्चीस`
     - `30`: `tees`, `तीस`
     - `35`: `paintees`, `पैंतीस`
     - `40`: `chalis`, `chaalis`, `चालीस`
     - `45`: `paintalis`, `पैंतालीस`
     - `50`: `pachaas`, `pachas`, `पचास`
     - `55`: `pachpan`, `पचपन`
     - `60`: `saath`, `sath`, `साठ`
     - `65`: `painsath`, `पैंसठ`
     - `70`: `sattar`, `सत्तर`
     - `75`: `pachhattar`, `पचहत्तर`
     - `80`: `assi`, `अस्सी`
     - `85`: `pachasi`, `पचासी`
     - `90`: `nabbe`, `नब्बे`
     - `95`: `panchaanve`, `panchanve`, `पचानवे`, `पन्चानवे`
     - `100`: `sau`, `सौ`
   - **`101–240` Bounded `sau` Composition:** `(optional 'ek'/'एक' [1] | 'do'/'दो' [2]) + ('sau'/'सौ') + optional <supported 1..95 token from the enumerated lists above>` where `multiplier * 100 + remainder <= 240` (e.g., `ek sau paanch` / `एक सौ पांच` → `105`, `sau das` / `सौ दस` → `110`, `ek sau bees` / `एक सौ बीस` → `120`, `ek sau pachchees` → `125`, `do sau` / `दो सौ` → `200`, `do sau das` / `दो सौ दस` → `210`, `do sau chalis` / `दो सौ चालीस` → `240`). Values `> 240` or remainders not in the enumerated vocabulary remain unparsed (`needs_review`).
   - **Enumerated Hindi Half-Unit Forms (`+0.5`):**
     - `1.5`: `dedh`, `डेढ़`
     - `2.5`: `dhai`, `ढाई`
     - Exact supported `saadhe` combinations (prefix `saadhe` | `sadhe` | `साढ़े` + exact enumerated `3..20` word or digit):
       - `3.5`: `saadhe teen` / `sadhe teen` / `साढ़े तीन` / `saadhe 3` / `साढ़े 3`
       - `4.5`: `saadhe chaar` / `saadhe char` / `sadhe chaar` / `साढ़े चार` / `saadhe 4` / `साढ़े 4`
       - `5.5`: `saadhe paanch` / `saadhe panch` / `sadhe paanch` / `साढ़े पांच` / `साढ़े पाँच` / `saadhe 5` / `साढ़े 5`
       - `6.5`: `saadhe chhah` / `saadhe che` / `saadhe chhe` / `sadhe chhah` / `साढ़े छह` / `साढ़े छे` / `saadhe 6` / `साढ़े 6`
       - `7.5`: `saadhe saat` / `sadhe saat` / `साढ़े सात` / `saadhe 7` / `साढ़े 7`
       - `8.5`: `saadhe aath` / `saadhe ath` / `sadhe aath` / `साढ़े आठ` / `saadhe 8` / `साढ़े 8`
       - `9.5`: `saadhe nau` / `sadhe nau` / `साढ़े नौ` / `saadhe 9` / `साढ़े 9`
       - `10.5`: `saadhe das` / `sadhe das` / `साढ़े दस` / `saadhe 10` / `साढ़े 10`
       - `11.5`: `saadhe gyarah` / `sadhe gyarah` / `साढ़े ग्यारह` / `saadhe 11` / `साढ़े 11`
       - `12.5`: `saadhe barah` / `sadhe barah` / `साढ़े बारह` / `saadhe 12` / `साढ़े 12`
       - `13.5`: `saadhe terah` / `sadhe terah` / `साढ़े तेरह` / `saadhe 13` / `साढ़े 13`
       - `14.5`: `saadhe chaudah` / `sadhe chaudah` / `साढ़े चौदह` / `saadhe 14` / `साढ़े 14`
       - `15.5`: `saadhe pandrah` / `sadhe pandrah` / `साढ़े पंद्रह` / `saadhe 15` / `साढ़े 15`
       - `16.5`: `saadhe solah` / `sadhe solah` / `साढ़े सोलह` / `saadhe 16` / `साढ़े 16`
       - `17.5`: `saadhe satrah` / `sadhe satrah` / `साढ़े सत्रह` / `saadhe 17` / `साढ़े 17`
       - `18.5`: `saadhe atharah` / `sadhe atharah` / `साढ़े अठारह` / `saadhe 18` / `साढ़े 18`
       - `19.5`: `saadhe unnees` / `saadhe unnis` / `sadhe unnees` / `साढ़े उन्नीस` / `saadhe 19` / `साढ़े 19`
       - `20.5`: `saadhe bees` / `sadhe bees` / `साढ़े बीस` / `saadhe 20` / `साढ़े 20`
     - `saadhe` combined with `1`, `2`, `> 20`, or unlisted words is unsupported and routes to `needs_review`.
4. **Explicit Parser Number Limitations:**
   - Unmapped regional/tribal dialects, non-standard phonetic spellings, unlisted intermediate Hindi verbal numbers (e.g., `21` `ikkees`, `37` `saintees`, `68` `adsath`), fused Telugu half-units `> 12.5`, half-units `> 20.5`, undocumented Telugu `200+` variants, and verbal numbers `>= 241` remain unparsed and trigger `needs_review` with warnings rather than guessing.

### 3.3 Field Extraction, Canonical Age Conversion & Strict No-Guess Policy
1. **Age (`ageMonths`, `ageInputValue`, `ageInputUnit`):**
   - **Years cues:** `year`, `years`, `yr`, `yrs`, `y`, `samvatsaram`, `samvatsaralu`, `yellu`, `సంవత్సరం`, `సంవత్సరాలు`, `ఏళ్ళు`, `saal`, `varsh`, `साल`, `वर्ष`, `age`, `vayasu`, `వయసు`, `उम्र`.
   - **Months cues:** `month`, `months`, `mo`, `mos`, `nela`, `nelalu`, `నెల`, `నెలలు`, `mahina`, `mahine`, `महीना`, `महीने`.
   - **Canonical Conversion & Rounding Rules (`toCanonicalAgeMonths`):**
     - **If `ageInputUnit === 'months'`:** `ageInputValue` must be finite, `> 0 && <= 240`. Canonical `ageMonths = Math.round(ageInputValue * 10) / 10` (preserves whole months and tenth-decimal months without IEEE-754 drift, e.g., `2.5` → `2.5`, `36` → `36`).
     - **If `ageInputUnit === 'years'`:** Fractional years are permitted (`ageInputValue` finite, `> 0 && <= 20`, e.g., `0.5`, `1.2`, `1.5`, `3.5`). Canonical `ageMonths = Math.round(ageInputValue * 12)` (`0.5` → `6`, `1.2` → `14`, `1.5` → `18`, `3.5` → `42`). Converted `ageMonths` MUST be `>= 1 && <= 240` (tiny fractions like `0.01` years rounding to `0` months are rejected as out-of-range).
2. **Weight (`weightKg`):**
   - **Kg cues:** `kg`, `kgs`, `kilo`, `kilos`, `kilogram`, `kilograms`, `కిలో`, `కిలోలు`, `కేజీ`, `బరువు`, `baruvu`, `wajan`, `vajan`, `वजन`, `किग्रा`, `किलो`.
   - **Grams cues:** `g`, `gm`, `gms`, `gram`, `grams`, `గ్రాములు`, `ग्राम` → divide by `1000` (`8500 g` → `8.5`).
3. **Height (`heightCm`):**
   - **Cm cues:** `cm`, `cms`, `centimeter`, `centimeters`, `సెంటీమీటర్లు`, `సెంమీ`, `ఎత్తు`, `etthu`, `height`, `lambai`, `kad`, `ऊंचाई`, `लंबाई`, `सेमी`.
   - **Meters cues:** explicit `m` / `meter` / `meters` with finite `0 < value < 3` → `value * 100`.
4. **Child Name (`childName`):**
   - Match explicit cues (`name is`, `child name`, `name`, `peru`, `పేరు`, `naam`, `नाम`) followed by non-numeric name tokens up to the next field keyword or punctuation.
   - Fallback: leading alphabetic words (1–3 tokens) before the first age/weight/height/number token, stripping filler words (`child`, `baby`, `papa`, `pillavaadu`, `bachcha`).
5. **Strict No-Guess Rule for Ambiguous / Unlabeled Numbers:**
   - **NEVER automatically assign ambiguous or unlabeled numbers to `ageMonths`, `weightKg`, or `heightCm`.**
   - Any numeric token lacking an unambiguous field/unit cue (e.g., `"Raju 3 12 92"`) MUST be placed into `unassignedNumbers[]` with a clear warning, leaving unresolved fields `null` in `missingFields[]`.
6. **Range Bounds & Confidence Classification:**
   - Out-of-bounds checks: `ageMonths < 1` (when years) or `ageMonths <= 0 || > 240`, `weightKg <= 0 || > 100`, `heightCm <= 0 || > 220` emit warnings and set `confidence: 'low'`.
   - `high`: all 4 fields present, finite, within bounds, `unassignedNumbers.length === 0`, zero warnings.
   - `partial`: 2–3 fields present, or missing/ambiguous field warnings.
   - `low`: `< 2` fields present or sanity-bound failure.

### 3.4 Confirmation Keyword Matcher (M4)
Normalization: NFKC, trim, lowercase, strip trailing punctuation.

| Intent | English Tokens | Telugu (Latin & Script) | Hindi (Latin & Script) |
|---|---|---|---|
| **Confirm (`confirm`)** | `yes`, `yeah`, `yep`, `confirm`, `ok`, `okay`, `save` | `avunu`, `avnu`, `aunu`, `అవును` | `haan`, `ha`, `han`, `ji haan`, `हाँ`, `हां`, `जी हाँ` |
| **Reject / Edit (`reject`)** | `no`, `nope`, `cancel`, `wrong`, `edit`, `retry` | `kaadu`, `kadu`, `kadhu`, `కాదు` | `nahi`, `nahin`, `na`, `नहीं`, `नही` |
| **Unknown (`unknown`)** | Unrecognized, empty, or conflicting phrase (e.g., both confirm and reject tokens) | — | — |

---

## 4. Complete Input, Confirmation & Persistence State Machine (M1–M5)

Every input method (Live Mic, Sample Clip, Typed Transcript, Direct Form Entry/Edit) converges on the same **confirmation-before-save** and **single-save** contract:

```text
idle
 ├── [Start Mic] ────────────────────> listening ──(transcript)──> parsing
 ├── [Use Sample Transcript] ────────────────────────────────────> parsing
 ├── [Extract Typed Transcript] ─────────────────────────────────> parsing
 └── [Enter / Edit Form Fields] ─────────────────────────────────> needs_review
                                                                     ▲      │
parsing ──(all 4 valid & unassignedNumbers empty)──> speaking_readback      │
   │                                                       │                │
   └──(missing / invalid / unassigned numbers)──> needs_review              │
                                                       ▲   │                │
                    [Review & Read Back (when valid)] ─┼───┘                │
                                                       │                    │
speaking_readback ──(TTS end / missing voice / timeout + 350ms)──> awaiting_confirmation
                                                                     │          │
                                    (Kaadu / Nahi / No / Edit / field edit)     │
                                                                                ▼ (Avunu / Haan / Yes or Confirm btn)
                                                                            saving (savingLockRef.current = true; single draftId)
                                                                             │                │
                                                           (Dexie resolves) ─┘                └─ (IndexedDB throws)
                                                                 ▼                                    ▼
                                                            saved_local                          save_error
                                                           (pending_sync;                   (draftId + confirmation kept;
                                                            draftId rotated)                 retry Save OR Edit -> needs_review)
```

### Mandatory Integrity Rules
1. **Typed-Input Transition Rules:**
   - **Typed Transcript Path:** Typing in the transcript box and clicking **Extract Fields** runs `parsing`. Valid complete extractions proceed to `speaking_readback` → `awaiting_confirmation`; incomplete or ambiguous extractions enter `needs_review` with missing fields highlighted.
   - **Direct Form Entry / Edit Path:** Editing any structured form field (from `idle`, `awaiting_confirmation`, or `save_error`) enters `needs_review` and **immediately clears prior confirmation metadata** (`confirmedAt`, `confirmationMethod`, `confirmationKeyword`), requiring a fresh `validate -> speaking_readback -> awaiting_confirmation -> explicit confirm` cycle before saving.
2. **Confirmation-Before-Save Gate:** No state transition may bypass `validate -> speaking_readback -> awaiting_confirmation -> explicit confirm` before writing to Dexie.
3. **Synchronous Duplicate-Save Lock & Lock Release:**
   - Each unsaved session holds one client UUID v4 `draftId` generated when starting a draft and kept across reviews, read-backs, and unedited `save_error` retries.
   - Save handler MUST check and acquire a **synchronous ref lock** (`savingLockRef.current = true` via `useRef` or equivalent synchronous guard) **before** the first `await` alongside disabling UI controls (`isSaving = true`), blocking same-tick double-taps, React StrictMode double calls, and voice+button race conditions.
   - The synchronous lock (`savingLockRef.current = false` and `isSaving = false`) MUST be released inside a `finally` block after **both** resolved (`saved_local`) and failed (`save_error`) Dexie attempts.
   - On `saved_local`: rotate/clear `draftId` and clear confirmation metadata so a completed draft cannot be saved twice.
4. **`save_error` Retry vs. Edit Rules:**
   - **IndexedDB Failure Honesty:** `await db.records.put(record)` MUST run inside `try/catch/finally`. On failure (`QuotaExceededError`, blocked storage, etc.), enter `save_error`, display an explicit storage failure error, retain the draft intact, and **NEVER** claim saved or increment saved counts.
   - **Unedited Retry from `save_error`:** Because `savingLockRef.current` is released in `finally`, clicking **Retry Save** (without modifying any field) retains the **same `draftId`** and existing confirmation metadata and re-runs idempotent `db.records.put(record)` keyed by `draftId`, ensuring retries never create duplicate local records.
   - **Edit from `save_error`:** Modifying any field from `save_error` keeps `draftId`, clears prior confirmation metadata, transitions to `needs_review`, and requires a fresh read-back and explicit confirmation before saving.
5. **Half-Duplex Echo Prevention & TTS Watchdog:** Stop `SpeechRecognition` before `speechSynthesis.speak()`, wait `350ms` after TTS ends before opening confirmation listening, handle missing `te-IN`/`hi-IN` OS voices immediately without blocking, and run an adaptive watchdog (`max(4000ms, text.length * 90ms)`) if Chrome `onend` stalls.

---

## 5. Express API Contracts (Single Container on Port `3000`)

All `/api/*` routes return `application/json`. Static React build files are served for all non-API routes (`GET /` → `index.html`).

### 5.1 Standard DTOs
```ts
export interface SyncBatchRequest {
  batchId: string;                        // UUID v4
  clientTimestamp: string;                // Calendar-valid UTC Z-format ISO-8601
  records: SyncRecordPayload[];           // Array length 1..100
}

export interface SyncItemSuccess {
  id: string;
  status: 'created' | 'updated' | 'duplicate';
}

export interface SyncItemFailure {
  recordIndex: number;                    // 0-based index into SyncBatchRequest.records[]
  id: string | null;                      // Trimmed string ID if item.id is a string; otherwise null
  code: SyncFailureCode;                  // 'VALIDATION_ERROR' | 'STALE_RECORD' | 'INTERNAL_ERROR'
  retryable: boolean;                     // false for VALIDATION_ERROR & STALE_RECORD; true for INTERNAL_ERROR
  message: string;
  serverUpdatedAt?: string;               // Returned when code === 'STALE_RECORD'
}

export interface SyncBatchResponse {
  batchId: string;
  serverTimestamp: string;                // Calendar-valid UTC Z-format ISO-8601
  synced: SyncItemSuccess[];
  failed: SyncItemFailure[];
}

export interface ApiErrorResponse {
  error: string;                          // e.g., 'INVALID_BATCH', 'LLM_KEY_NOT_SET', 'STORAGE_WRITE_ERROR'
  status?: string;                        // e.g., 'key not set'
  message: string;
  details?: string[];
}

export interface StorageWriteErrorResponse extends ApiErrorResponse {
  error: 'STORAGE_WRITE_ERROR';
  batchId: string;
  serverTimestamp: string;
  retryable: true;
  failed: SyncItemFailure[];              // Separates VALIDATION_ERROR/STALE_RECORD (retryable: false) from all otherwise-valid unacknowledged items including duplicates (INTERNAL_ERROR, retryable: true)
}
```

### 5.2 `GET /api/health`
Reports **backend readiness and LLM config status only** (never public internet status).
- **Response `200 OK`:**
```json
{
  "status": "ok",
  "service": "karyaloop",
  "timestamp": "2026-11-28T06:00:00.000Z",
  "storage": {
    "type": "json-file",
    "ready": true,
    "recordCount": 0
  },
  "llm": {
    "configured": false,
    "status": "key not set"
  }
}
```
> When `LLM_API_KEY` is non-empty, `llm` returns `{ "configured": true, "status": "configured" }`.

### 5.3 `POST /api/sync`

#### A. Batch-Level Rejection (`400 Bad Request` — Whole Request Rejected, Zero Records Written)
Reject the entire request with `ApiErrorResponse` (`error: "INVALID_BATCH"`) if:
- Body is missing, malformed JSON, or not a plain JSON object.
- `batchId` is missing or not a valid UUID v4 string.
- `clientTimestamp` is missing or fails strict calendar-valid UTC `Z`-format timestamp validation.
- `records` is missing, not an Array, `records.length < 1`, or `records.length > 100`.

#### B. Strict Per-Record Validation (Valid Batch Envelope → Individual Failures Put in `failed[]`)
Inside a valid batch envelope, each item at `recordIndex` (`0..records.length - 1`) is validated independently. Invalid individual items do **not** reject valid siblings; each invalid item is added to `failed[]` with `recordIndex`, `id` (`typeof item.id === 'string' ? item.id.trim() || null : null`), `code: "VALIDATION_ERROR"`, `retryable: false`:
- **Item type:** must be a non-null plain object (not array/primitive).
- `id`: valid UUID v4 string.
- `childName`: `typeof === 'string'`, trimmed length `1..80`.
- **Numbers (`Number.isFinite` required — reject `NaN`, `Infinity`, strings, `null`):**
  - `ageMonths`: `Number.isFinite(v)`, `v > 0 && v <= 240`.
  - `ageInputValue`: `Number.isFinite(v)`, `v > 0`.
  - `weightKg`: `Number.isFinite(v)`, `v > 0 && v <= 100`.
  - `heightCm`: `Number.isFinite(v)`, `v > 0 && v <= 220`.
- **Age Unit & Exact Conversion Consistency:**
  - `ageInputUnit`: strictly `'years' | 'months'`.
  - If `ageInputUnit === 'months'`: `ageInputValue <= 240` and strict finite comparison `Math.abs(ageMonths - Math.round(ageInputValue * 10) / 10) < 1e-6`.
  - If `ageInputUnit === 'years'`: `ageInputValue <= 20`, `ageMonths === Math.round(ageInputValue * 12)`, and `ageMonths >= 1` (reject fractional-year inputs that round to `0` months).
- **Strict Enums & Strings:**
  - `language`: strictly `'en' | 'te' | 'hi'`.
  - `inputMode`: strictly `'voice' | 'sample_clip' | 'typed'`.
  - `rawTranscript`: `typeof === 'string'`, length `<= 2000`.
  - `confirmationMethod`: strictly `'voice' | 'button'`.
  - `confirmationKeyword`: `null` or `typeof === 'string'` with trimmed length `1..64`.
  - `screeningFlag`: strictly `'demo_ok' | 'demo_review' | 'unscreened'`.
  - `screeningLabel`: `typeof === 'string'`, length `<= 200` (must contain `"DEMO ONLY"` when `screeningFlag !== 'unscreened'`).
  - `isDemoData`: strictly `=== true`.
- **Strict Calendar-Valid UTC `Z`-Format Timestamps (`clientTimestamp`, `confirmedAt`, `createdAt`, `updatedAt`):**
  Every timestamp MUST pass the `parseStrictUtcMs(ts)` round-trip algorithm returning canonical UTC epoch milliseconds (reject `> 3` fractional digits without silent truncation):
  ```ts
  function parseStrictUtcMs(ts: unknown): number | null {
    if (typeof ts !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/.exec(ts);
    if (!match) return null; // Rejects >3 fractional digits, non-Z offsets, or malformed format

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6]);
    const ms = match[7] ? Number(match[7].padEnd(3, '0')) : 0; // .1Z->100, .01Z->10, .001Z->1

    if (year < 1 || year > 9999) return null;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    if (hour > 23 || minute > 59 || second > 59 || ms > 999) return null;

    const d = new Date(0);
    d.setUTCFullYear(year, month - 1, day);
    d.setUTCHours(hour, minute, second, ms);

    if (
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() !== month - 1 ||
      d.getUTCDate() !== day ||
      d.getUTCHours() !== hour ||
      d.getUTCMinutes() !== minute ||
      d.getUTCSeconds() !== second ||
      d.getUTCMilliseconds() !== ms
    ) {
      return null; // Rejects calendar rollovers (e.g., 2026-02-29T00:00:00Z, 2026-04-31T12:00:00Z)
    }
    return d.getTime();
  }
  ```
  - Ordering via canonical UTC milliseconds (`parseStrictUtcMs`): `updatedAtMs >= createdAtMs` and `confirmedAtMs >= createdAtMs`.

#### C. Canonical Payload Normalization, Idempotency & `STALE_RECORD` Conflict Policy
1. **Canonical Payload Comparison (for equal-timestamp checks):**
   - **Compared `SyncRecordPayload` fields:** `id`, `childName`, `ageMonths`, `ageInputValue`, `ageInputUnit`, `weightKg`, `heightCm`, `language`, `inputMode`, `rawTranscript`, `confirmationMethod`, `confirmationKeyword`, `confirmedAt`, `screeningFlag`, `screeningLabel`, `createdAt`, `updatedAt`, `isDemoData`.
   - **Excluded fields:** Server-managed `syncedAt` and client queue fields (`syncStatus`, `retryCount`, `lastSyncError`, `lastSyncFailureCode`, `syncRetryable`).
   - **Deterministic Normalization:**
     - `id`: lowercased trimmed UUID v4 string.
     - Strings (`childName`, `rawTranscript`, `screeningLabel`, and `confirmationKeyword` when non-null): `NFKC` normalized and `.trim()`med (`null` stays `null`).
     - Numbers (`ageMonths`, `ageInputValue`, `weightKg`, `heightCm`): **strict finite-number comparison** (`typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b) && Object.is(a, b)`). Never equate `NaN`, `0`, or `-0` via fallback conversions.
     - Timestamps (`confirmedAt`, `createdAt`, `updatedAt`): canonical UTC epoch integer milliseconds (`parseStrictUtcMs(ts)`).
     - Enums & booleans: strict `===` equality, independent of JSON key order.
2. **Timestamp-Ordered Upsert & Conflict Policy:**
   Under an in-process write mutex, compare `incomingTime = parseStrictUtcMs(incoming.updatedAt)` against `existingTime = parseStrictUtcMs(existing.updatedAt)`:
   - **New UUID:** Stage insert (`status: "created"`).
   - **`incomingTime > existingTime`:** Stage update (`status: "updated"`).
   - **`incomingTime === existingTime` + canonical payload matches:** Treat as already synced (`status: "duplicate"`, no write needed for this item).
   - **`incomingTime < existingTime`:** **Reject** (`failed[]`: `recordIndex`, `id`, `code: "STALE_RECORD"`, `retryable: false`, `serverUpdatedAt: existing.updatedAt`). Never overwrite newer server data.
   - **`incomingTime === existingTime` + canonical payload differs:** **Reject** (`failed[]`: `recordIndex`, `id`, `code: "STALE_RECORD"`, `retryable: false`, `serverUpdatedAt: existing.updatedAt`). Never overwrite existing server data.
3. **Atomic Persistence Failure Rule (Mixed Batches & Zero False Acknowledgements):**
   - Do **NOT** finalize or return `200 OK` / `synced[]` containing any staged `'created'` or `'updated'` IDs until `await writeAtomicJson(...)` (`<file>.tmp` → `fs.rename`) succeeds.
   - **Mixed-Batch Atomic Write Failure (`duplicate` + `created`/`updated` + optional `VALIDATION_ERROR`/`STALE_RECORD`):** When `writeAtomicJson` throws:
     - Clean up any `.tmp` file best-effort and leave the prior on-disk JSON file untouched.
     - Return **HTTP `500` `StorageWriteErrorResponse`** (`error: "STORAGE_WRITE_ERROR"`, `retryable: true`) with **no `synced[]` acknowledgements** (even for records that matched existing on-disk `duplicate` entries).
     - Populate `failed: SyncItemFailure[]` for the entire batch as follows:
       - Preserve every per-item `VALIDATION_ERROR` and `STALE_RECORD` failure with `retryable: false`.
       - Return **all otherwise-valid, unacknowledged records in the aborted batch—including both `duplicate` records and staged `created`/`updated` records—as `code: "INTERNAL_ERROR"`, `retryable: true`** (`recordIndex`, `id`, message `"Atomic JSON storage write failed; batch unacknowledged"`).
     - On subsequent client retry, `created`/`updated` records persist cleanly and `duplicate` records resolve idempotently as `status: "duplicate"` (`synced[]`) with zero duplicates created.

#### D. Client Partial-Batch & `500` Reconciliation Policy
- **On `200 OK` (`SyncBatchResponse`):**
  - `response.synced[]`: update matched Dexie record to `syncStatus: 'synced'`, `syncedAt: response.serverTimestamp`, `lastSyncError: null`, `lastSyncFailureCode: null`, `syncRetryable: true`.
  - `response.failed[]`: resolve target record by valid `failure.id` matching a sent record, falling back to `batchRecords[failure.recordIndex]?.id` when `failure.id` is `null`, invalid, or unmatched (safely ignoring out-of-range indices). Update matched Dexie record to `syncStatus: 'sync_failed'`, `retryCount: retryCount + 1`, `lastSyncError: failure.message`, `lastSyncFailureCode: failure.code`, `syncRetryable: failure.retryable`.
- **On `500 STORAGE_WRITE_ERROR` (`StorageWriteErrorResponse`):**
  - **Zero** records are marked `'synced'`.
  - If `failed[]` is present, reconcile each item by `id` / `recordIndex` fallback so `VALIDATION_ERROR`/`STALE_RECORD` items become `sync_failed` (`syncRetryable: false`) while all otherwise-valid unacknowledged records (including `duplicate` records and staged `created`/`updated` records) become `sync_failed` with `lastSyncFailureCode: 'INTERNAL_ERROR'`, `syncRetryable: true`, `retryCount: retryCount + 1`.
- **On network/timeout (`8000ms`) or bare `5xx` without `failed[]`:** mark all batch records `syncStatus: 'sync_failed'`, `lastSyncFailureCode: 'INTERNAL_ERROR'`, `syncRetryable: true`, `retryCount: retryCount + 1`.
- **Retry Eligibility:** Automatic sync and bulk **Sync Now** retry only `syncStatus === 'pending_sync'` or (`syncStatus === 'sync_failed' && syncRetryable === true`). Items with `STALE_RECORD` or `VALIDATION_ERROR` (`syncRetryable === false`) remain non-retryable until locally inspected/edited (which updates `updatedAt`, resets `syncRetryable: true`, clears failure fields, and transitions to `pending_sync`).

### 5.4 `GET /api/records`
Returns all synthetic records persisted in the server JSON store: `{ "count": number, "records": ServerGrowthRecord[] }`.

### 5.5 `POST /api/extract` (Optional SHOULD-BUILD Endpoint, M9)
- **Validation:** `transcript` non-empty string (`<= 2000` chars), `language` in `'en' | 'te' | 'hi' | 'auto'` (otherwise `400 INVALID_REQUEST`).
- **When `LLM_API_KEY` is missing/empty:** Returns `503 Service Unavailable`:
  ```json
  {
    "error": "LLM_KEY_NOT_SET",
    "status": "key not set",
    "message": "Optional LLM extraction unavailable: key not set. Use local rule-based parser."
  }
  ```
- **When configured:** Calls server-side LLM provider (never client-side); on upstream failure/timeout returns `502` so client falls back cleanly to local rule-based parser.

---

## 6. `DEMO ONLY` Screening Alert Rules (M7)

> **STRICT PROHIBITION:** Do **NOT** invent, copy unverified numbers, or imply WHO Child Growth Standards (`Z`-scores, weight-for-age, height-for-age, MUAC) or make clinical classifications/diagnoses (`normal`, `underweight`, `stunted`, `wasted`, `SAM`, `MAM`). Authoritative WHO thresholds remain **unimplemented**.

1. **Purpose:** Purely synthetic UI demonstration showing how an alert badge surfaces during review/register views.
2. **Required Labeling:** Every alert badge, card, print view, and CSV row MUST carry:
   - **`DEMO ONLY — NOT FOR CLINICAL USE`**
   - Explanatory sub-text: *"Synthetic UI demonstration only. No clinical classification or WHO growth standards are implemented."*
3. **Rule Behavior:** Evaluates synthetic non-clinical demo conditions (exact trigger option tracked as `Q1` in `docs/DECISIONS.md`) returning `screeningFlag: 'demo_review' | 'demo_ok'` and a non-clinical `screeningLabel`.

---

## 7. Printable Register & CSV Export Specification (M8)

- **Search:** Client-side case-insensitive substring search across `childName` and `rawTranscript`, plus filter tabs (`All`, `Pending Sync`, `Synced`, `Sync Failed`, `Demo Alert`).
- **Printable Register:** CSS `@media print` view hiding interactive controls, displaying banner `KaryaLoop Anganwadi Growth Register — DEMO PROTOTYPE ONLY (Synthetic Data)`, table (`Name`, `Age`, `Weight (kg)`, `Height (cm)`, `Sync Status`, `DEMO Screening`), and print timestamp.
- **CSV Export:**
  - Filename: `karyaloop-demo-records-YYYYMMDD-HHmm.csv`.
  - Prepend UTF-8 BOM (`\uFEFF`) for Excel Telugu/Devanagari rendering.
  - Exact columns: `id,childName,ageMonths,ageInputValue,ageInputUnit,weightKg,heightCm,language,inputMode,confirmedAt,syncStatus,screeningFlag,screeningLabel`.
  - **Age Serialization:** `ageMonths` outputs finite canonical number; `ageInputValue` outputs finite numeric entered value; `ageInputUnit` outputs `'years'` or `'months'`.
  - **Formula-Injection Guard:** Any cell whose string representation (raw or after leading whitespace) starts with `=`, `+`, `-`, `@`, `\t`, or `\r` MUST be prefixed with `'` before RFC 4180 CSV double-quote escaping.

---

## 8. Error Handling Matrix

| Failure Scenario | Expected Behavior |
|---|---|
| `SpeechRecognition` unsupported or offline ASR error | Keep Sample Voice Clips & Typed Input active with clear non-blocking banner |
| `speechSynthesis` missing voice or hung `onend` | Watchdog resolves read-back cleanly; tap Confirm/Edit buttons remain enabled |
| IndexedDB unavailable / `QuotaExceededError` | Enter `save_error`, release `savingLockRef`, preserve `draftId` & confirmation for unedited retry; reset confirmation on any edit; **never** claim saved |
| Ambiguous unlabeled numbers or `>= 241` verbal numbers | Keep unresolved fields `null`, populate `unassignedNumbers[]`, route to `needs_review` |
| Backend unreachable (`/api/health` fails) | Set `backendStatus: 'unreachable'`; queue stays safely in Dexie (`pending_sync`) |
| Malformed `POST /api/sync` batch | Return `400 INVALID_BATCH`; write zero records |
| Individual invalid / `STALE_RECORD` item in batch | Return `200` partial batch with `recordIndex` + `id`; valid items become `synced`, failed items set `sync_failed` (`syncRetryable: false`) |
| Atomic JSON disk write failure during sync | Return `500 STORAGE_WRITE_ERROR` with **no `synced[]`** and `failed[]` separating `VALIDATION_ERROR`/`STALE_RECORD` (`retryable: false`) from all otherwise-valid unacknowledged items including duplicates (`INTERNAL_ERROR`, `retryable: true`) |
| Missing `LLM_API_KEY` | `/api/health`, `/api/extract` (`503`), and UI display `"key not set"`; rule-based parser remains primary |

---

## 9. Testing Requirements (Vitest + Smoke Tests)

- **M2 Parser Suite:** `35+` Vitest cases covering:
  - English (`0–99`, `100`, `105`, `112`, `210`, `240`), Telugu (`0–19`, `20–90`, tens+unit compounds, `vanda`/`noota` `100–199`, `rendu vandalu` `200`, `rendu vandala` `201`, `221`, `235`, `240`, all enumerated fused Latin/Unicode Telugu half-units `1.5–12.5` including `11.5` `padakondunnara`/`పదకొండున్నర` and spaced `1.5–20.5`), and Hindi (enumerated `0–20`, `25–100` multiples of 5, `sau` `101–240`, `dedh`/`dhai`, and enumerated `saadhe` `3.5–20.5`).
  - Explicit negative boundary tests: `>= 241` (`rendu vandala nalabhai okati` `241`, `two hundred forty one`), unlisted Hindi words (`21` `ikkees`, `37` `saintees`), fused Telugu half-units `> 12.5`, half-units `> 20.5`, undocumented `200+` Telugu forms (`rendu vanda ...`), and unsupported dialects falling back to `needs_review`.
  - Strict no-guess unlabeled-number tests (`unassignedNumbers[]` + `needs_review`) and fractional-year age rounding (`0.5`, `1.2`, `1.5`, `3.5`, and `0.01` rejected).
- **M4 Confirmation & State Machine Suite:** Unit tests for `Avunu`/`Kaadu`/`Haan`/`Nahi`/`Yes`/`No` (+ Unicode scripts), typed-transcript & direct-form-edit transitions, confirmation-before-save gating, synchronous `savingLockRef` lock + `finally` release, and duplicate-save guard.
- **M5 Storage Honesty Suite:** Unit/integration tests verifying Dexie persistence on confirm, `save_error` behavior when IndexedDB throws, unedited retry keeping `draftId` + idempotent `put`, and field edit from `save_error` invalidating confirmation.
- **M6 Sync & API Integration Suite:** Express handler tests for:
  - `GET /api/health` and `400 INVALID_BATCH` malformed batch rejection.
  - `200` partial batch (`synced[]` + `failed[]` with `recordIndex` and `null` ID fallback reconciliation).
  - Strict validation: `Number.isFinite` (`NaN`/`Infinity`), enums, `parseStrictUtcMs` (`0001–9999`, `.1Z`=`100`ms, `.01Z`=`10`ms, `.001Z`=`1`ms, rejecting `> 3` fractional digits `.1234Z`, `2026-02-29T00:00:00Z`, `0000-...`, `+05:30`), and `ageInputValue`/`ageInputUnit` exact rounding consistency.
  - `STALE_RECORD` policy + canonical payload normalization (excluding `syncedAt`, strict finite numeric equality, canonical UTC millisecond equality).
  - Mocked atomic JSON write failure on a mixed batch (`duplicate` + `created`/`updated` + `VALIDATION_ERROR`/`STALE_RECORD`) returning `500 STORAGE_WRITE_ERROR` with zero `synced[]` acknowledgements, reporting all otherwise-valid unacknowledged items (including `duplicate`) as `INTERNAL_ERROR` (`retryable: true`), preserving `VALIDATION_ERROR`/`STALE_RECORD` as `retryable: false`, preserving on-disk JSON intact, and confirming safe idempotent retry.
- **M7–M8 Utility Suite:** Synthetic `DEMO ONLY` non-clinical evaluator, CSV UTF-8 BOM + `ageMonths`/`ageInputValue`/`ageInputUnit` serialization + formula-injection neutralization, and search filters.
- **M10 Fresh-Clone Test:** Clean-room verification per [../.agents/workflows/fresh-clone-test.md](../.agents/workflows/fresh-clone-test.md).
