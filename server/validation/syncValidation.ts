import {
  type AppLanguage,
  CONFIRMATION_KEYWORD_MAX_LENGTH,
  type ConfirmationMethod,
  type DraftConfirmationDetails,
  validateConfirmationMethodAndKeyword
} from './confirmationRules';

export { CONFIRMATION_KEYWORD_MAX_LENGTH };

export const CHILD_NAME_MAX_LENGTH = 80;
export const RAW_TRANSCRIPT_MAX_LENGTH = 2000;
export const SCREENING_LABEL_MAX_LENGTH = 200;
export const AGE_MONTHS_MAX = 240;
export const AGE_YEARS_MAX = 20;
export const WEIGHT_KG_MAX = 100;
export const HEIGHT_CM_MAX = 220;
export const SYNC_MAX_BATCH_RECORDS = 100;

export const PRE_M7_SCREENING_FLAG = 'unscreened' as const;
export const PRE_M7_SCREENING_LABEL = 'DEMO ONLY — NOT SCREENED';

export const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const STRICT_UTC_ISO_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

export type InputMode = 'voice' | 'sample_clip' | 'typed';
export type AgeUnit = 'years' | 'months';
export type SyncStatus = 'pending_sync' | 'syncing' | 'synced' | 'sync_failed';
export type SyncFailureCode = 'VALIDATION_ERROR' | 'STALE_RECORD' | 'INTERNAL_ERROR';
export type ScreeningFlag = 'demo_ok' | 'demo_review' | 'unscreened';

export interface HealthPayload {
  status: string;
  service: string;
  timestamp: string;
  storage: {
    type: string;
    ready: boolean;
    recordCount: number;
  };
  llm: {
    configured: boolean;
    status: string;
  };
}

export interface GrowthRecord {
  id: string;
  childName: string;
  ageMonths: number;
  ageInputValue: number;
  ageInputUnit: AgeUnit;
  weightKg: number;
  heightCm: number;
  language: AppLanguage;
  inputMode: InputMode;
  rawTranscript: string;
  confirmationMethod: ConfirmationMethod;
  confirmationKeyword: string | null;
  confirmedAt: string;
  screeningFlag: ScreeningFlag;
  screeningLabel: string;
  syncStatus: SyncStatus;
  retryCount: number;
  lastSyncError: string | null;
  lastSyncFailureCode: SyncFailureCode | null;
  syncRetryable: boolean;
  createdAt: string;
  updatedAt: string;
  syncedAt: string | null;
  isDemoData: true;
}

export type SyncRecordPayload = Omit<
  GrowthRecord,
  'syncStatus' | 'retryCount' | 'lastSyncError' | 'lastSyncFailureCode' | 'syncRetryable' | 'syncedAt'
>;

export interface ServerGrowthRecord extends SyncRecordPayload {
  syncedAt: string;
}

export interface SyncBatchRequest {
  batchId: string;
  clientTimestamp: string;
  records: SyncRecordPayload[];
}

export type SyncItemSuccessStatus = 'created' | 'updated' | 'duplicate';

export interface SyncItemSuccess {
  id: string;
  status: SyncItemSuccessStatus;
}

export interface SyncItemFailure {
  recordIndex: number;
  id: string | null;
  code: SyncFailureCode;
  retryable: boolean;
  message: string;
  serverUpdatedAt?: string;
}

export interface SyncBatchResponse {
  batchId: string;
  serverTimestamp: string;
  synced: SyncItemSuccess[];
  failed: SyncItemFailure[];
}

export interface ApiErrorResponse {
  error: string;
  status?: string;
  message: string;
  details?: string[];
}

export interface StorageWriteErrorResponse extends ApiErrorResponse {
  error: 'STORAGE_WRITE_ERROR';
  batchId: string;
  serverTimestamp: string;
  retryable: true;
  failed: SyncItemFailure[];
}

export interface ServerRecordsListResponse {
  count: number;
  records: ServerGrowthRecord[];
}

export type SyncValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export type AgeConversionResult =
  | { ok: true; value: number }
  | { ok: false; missing: boolean; error: string };

const VALID_LANGUAGES = new Set<AppLanguage>(['en', 'te', 'hi']);
const VALID_INPUT_MODES = new Set<InputMode>(['voice', 'sample_clip', 'typed']);
const VALID_SCREENING_FLAGS = new Set<ScreeningFlag>([
  'demo_ok',
  'demo_review',
  'unscreened'
]);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function isValidUuidV4(value: unknown): value is string {
  return typeof value === 'string' && UUID_V4_PATTERN.test(value);
}

/**
 * Validates calendar-valid UTC Z-format ISO-8601 timestamps per SPEC.md 5.3B.
 * Rejects >3 fractional digits, invalid dates (e.g. 2026-02-29), year 0000, and non-Z offsets.
 */
export function parseStrictUtcMs(ts: unknown): number | null {
  if (typeof ts !== 'string') {
    return null;
  }
  const match = STRICT_UTC_ISO_PATTERN.exec(ts);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const ms = match[7] ? Number(match[7].padEnd(3, '0')) : 0;

  if (year < 1 || year > 9999) {
    return null;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  if (hour > 23 || minute > 59 || second > 59 || ms > 999) {
    return null;
  }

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
    return null;
  }

  return d.getTime();
}

/**
 * Converts age input value and unit ('years' | 'months') into canonical ageMonths per SPEC.md.
 */
export function toCanonicalAgeMonths(
  ageInputValue: number,
  ageInputUnit: AgeUnit
): AgeConversionResult {
  if (!Number.isFinite(ageInputValue) || ageInputValue <= 0) {
    return { ok: false, missing: false, error: 'Age must be greater than 0.' };
  }

  if (ageInputUnit === 'months') {
    if (ageInputValue > AGE_MONTHS_MAX) {
      return {
        ok: false,
        missing: false,
        error: `Age in months must be ${AGE_MONTHS_MAX} or less.`
      };
    }

    const ageMonths = Math.round(ageInputValue * 10) / 10;
    if (ageMonths <= 0 || ageMonths > AGE_MONTHS_MAX) {
      return {
        ok: false,
        missing: false,
        error: `Age in months must round to between 0.1 and ${AGE_MONTHS_MAX} months.`
      };
    }
    return { ok: true, value: ageMonths };
  }

  if (ageInputValue > AGE_YEARS_MAX) {
    return {
      ok: false,
      missing: false,
      error: `Age in years must be ${AGE_YEARS_MAX} or less (max ${AGE_MONTHS_MAX} months).`
    };
  }

  const ageMonths = Math.round(ageInputValue * 12);
  if (ageMonths < 1 || ageMonths > AGE_MONTHS_MAX) {
    return {
      ok: false,
      missing: false,
      error: `Age in years must convert to between 1 and ${AGE_MONTHS_MAX} months.`
    };
  }

  return { ok: true, value: ageMonths };
}

/**
 * Validates UTC confirmation timestamp alongside M5 method-specific confirmation provenance.
 */
export function validateConfirmationMetadata(
  confirmationMethod: unknown,
  confirmationKeyword: unknown,
  confirmedAt: unknown
): SyncValidationResult<DraftConfirmationDetails> {
  if (parseStrictUtcMs(confirmedAt) === null) {
    return {
      ok: false,
      error: 'Confirmation timestamp confirmedAt must be a calendar-valid UTC Z ISO-8601 string.'
    };
  }

  const methodCheck = validateConfirmationMethodAndKeyword(
    confirmationMethod,
    confirmationKeyword
  );
  if (!methodCheck.ok) {
    return methodCheck;
  }

  return {
    ok: true,
    value: {
      confirmationMethod: methodCheck.value.confirmationMethod,
      confirmationKeyword: methodCheck.value.confirmationKeyword,
      confirmedAt: confirmedAt as string
    }
  };
}

export function validateSyncBatchEnvelope(
  body: unknown
):
  | {
      ok: true;
      value: { batchId: string; clientTimestamp: string; records: unknown[] };
    }
  | { ok: false; message: string; details: string[] } {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      message: 'Malformed sync batch request body.',
      details: ['Request body must be a plain JSON object.']
    };
  }

  const details: string[] = [];

  if (!isValidUuidV4(body.batchId)) {
    details.push('batchId must be a valid UUID v4 string.');
  }

  if (parseStrictUtcMs(body.clientTimestamp) === null) {
    details.push('clientTimestamp must be a calendar-valid UTC Z ISO-8601 timestamp.');
  }

  if (!Array.isArray(body.records)) {
    details.push('records must be an array of 1 to 100 items.');
  } else if (body.records.length < 1 || body.records.length > SYNC_MAX_BATCH_RECORDS) {
    details.push(
      `records length must be between 1 and ${SYNC_MAX_BATCH_RECORDS} (received ${body.records.length}).`
    );
  }

  if (details.length > 0) {
    return {
      ok: false,
      message: details[0],
      details
    };
  }

  return {
    ok: true,
    value: {
      batchId: body.batchId as string,
      clientTimestamp: body.clientTimestamp as string,
      records: body.records as unknown[]
    }
  };
}

export type SyncPayloadValidationResult =
  | { ok: true; value: SyncRecordPayload }
  | { ok: false; id: string | null; error: string };

/**
 * Validates all 18 SyncRecordPayload fields per SPEC.md 5.3B and strict M5 confirmation provenance.
 */
export function validateSyncRecordPayload(item: unknown): SyncPayloadValidationResult {
  if (!isPlainObject(item)) {
    return { ok: false, id: null, error: 'Record item must be a plain object.' };
  }

  const rawId =
    typeof item.id === 'string' && item.id.trim().length > 0 ? item.id.trim() : null;

  if (!isValidUuidV4(item.id)) {
    return { ok: false, id: rawId, error: 'Record id must be a valid UUID v4 string.' };
  }

  if (item.isDemoData !== true) {
    return {
      ok: false,
      id: rawId,
      error: 'Only synthetic demo records (isDemoData: true) may be synced.'
    };
  }

  if (typeof item.childName !== 'string') {
    return { ok: false, id: rawId, error: 'childName must be a string.' };
  }
  const trimmedName = item.childName.trim();
  if (trimmedName.length === 0 || trimmedName.length > CHILD_NAME_MAX_LENGTH) {
    return {
      ok: false,
      id: rawId,
      error: `childName trimmed length must be between 1 and ${CHILD_NAME_MAX_LENGTH} characters.`
    };
  }

  if (item.ageInputUnit !== 'years' && item.ageInputUnit !== 'months') {
    return { ok: false, id: rawId, error: 'ageInputUnit must be "years" or "months".' };
  }

  if (
    typeof item.ageInputValue !== 'number' ||
    !Number.isFinite(item.ageInputValue) ||
    item.ageInputValue <= 0
  ) {
    return {
      ok: false,
      id: rawId,
      error: 'ageInputValue must be a finite number greater than 0.'
    };
  }

  if (
    typeof item.ageMonths !== 'number' ||
    !Number.isFinite(item.ageMonths) ||
    item.ageMonths <= 0 ||
    item.ageMonths > AGE_MONTHS_MAX
  ) {
    return {
      ok: false,
      id: rawId,
      error: `ageMonths must be a finite number > 0 and <= ${AGE_MONTHS_MAX}.`
    };
  }

  const canonicalAge = toCanonicalAgeMonths(item.ageInputValue, item.ageInputUnit);
  if (!canonicalAge.ok) {
    return { ok: false, id: rawId, error: canonicalAge.error };
  }
  const ageMatches =
    item.ageInputUnit === 'months'
      ? Math.abs(item.ageMonths - canonicalAge.value) < 1e-6
      : item.ageMonths === canonicalAge.value;
  if (!ageMatches) {
    return {
      ok: false,
      id: rawId,
      error: 'ageMonths does not match canonical conversion of ageInputValue and ageInputUnit.'
    };
  }

  if (
    typeof item.weightKg !== 'number' ||
    !Number.isFinite(item.weightKg) ||
    item.weightKg <= 0 ||
    item.weightKg > WEIGHT_KG_MAX
  ) {
    return {
      ok: false,
      id: rawId,
      error: `weightKg must be a finite number > 0 and <= ${WEIGHT_KG_MAX}.`
    };
  }

  if (
    typeof item.heightCm !== 'number' ||
    !Number.isFinite(item.heightCm) ||
    item.heightCm <= 0 ||
    item.heightCm > HEIGHT_CM_MAX
  ) {
    return {
      ok: false,
      id: rawId,
      error: `heightCm must be a finite number > 0 and <= ${HEIGHT_CM_MAX}.`
    };
  }

  if (
    typeof item.language !== 'string' ||
    !VALID_LANGUAGES.has(item.language as AppLanguage)
  ) {
    return { ok: false, id: rawId, error: 'language must be "en", "te", or "hi".' };
  }

  if (
    typeof item.inputMode !== 'string' ||
    !VALID_INPUT_MODES.has(item.inputMode as InputMode)
  ) {
    return {
      ok: false,
      id: rawId,
      error: 'inputMode must be "voice", "sample_clip", or "typed".'
    };
  }

  if (typeof item.rawTranscript !== 'string') {
    return { ok: false, id: rawId, error: 'rawTranscript must be a string.' };
  }
  if (item.rawTranscript.length > RAW_TRANSCRIPT_MAX_LENGTH) {
    return {
      ok: false,
      id: rawId,
      error: `rawTranscript must be ${RAW_TRANSCRIPT_MAX_LENGTH} characters or fewer.`
    };
  }

  const confirmRes = validateConfirmationMetadata(
    item.confirmationMethod,
    item.confirmationKeyword,
    item.confirmedAt
  );
  if (!confirmRes.ok) {
    return { ok: false, id: rawId, error: confirmRes.error };
  }

  if (
    typeof item.screeningFlag !== 'string' ||
    !VALID_SCREENING_FLAGS.has(item.screeningFlag as ScreeningFlag)
  ) {
    return {
      ok: false,
      id: rawId,
      error: 'screeningFlag must be "demo_ok", "demo_review", or "unscreened".'
    };
  }

  if (typeof item.screeningLabel !== 'string') {
    return { ok: false, id: rawId, error: 'screeningLabel must be a string.' };
  }
  if (item.screeningLabel.length > SCREENING_LABEL_MAX_LENGTH) {
    return {
      ok: false,
      id: rawId,
      error: `screeningLabel must be ${SCREENING_LABEL_MAX_LENGTH} characters or fewer.`
    };
  }
  if (
    item.screeningFlag !== 'unscreened' &&
    !item.screeningLabel.includes('DEMO ONLY')
  ) {
    return {
      ok: false,
      id: rawId,
      error: 'screeningLabel must contain "DEMO ONLY" when screened.'
    };
  }

  const confirmedMs = parseStrictUtcMs(item.confirmedAt);
  const createdMs = parseStrictUtcMs(item.createdAt);
  const updatedMs = parseStrictUtcMs(item.updatedAt);
  if (confirmedMs === null || createdMs === null || updatedMs === null) {
    return {
      ok: false,
      id: rawId,
      error: 'Timestamps confirmedAt, createdAt, and updatedAt must be valid UTC Z ISO-8601 strings.'
    };
  }
  if (updatedMs < createdMs || confirmedMs < createdMs) {
    return {
      ok: false,
      id: rawId,
      error: 'Timestamps must satisfy createdAt <= confirmedAt and createdAt <= updatedAt.'
    };
  }

  return {
    ok: true,
    value: {
      id: item.id,
      childName: trimmedName,
      ageMonths: item.ageMonths,
      ageInputValue: item.ageInputValue,
      ageInputUnit: item.ageInputUnit,
      weightKg: item.weightKg,
      heightCm: item.heightCm,
      language: item.language as AppLanguage,
      inputMode: item.inputMode as InputMode,
      rawTranscript: item.rawTranscript,
      confirmationMethod: confirmRes.value.confirmationMethod,
      confirmationKeyword: confirmRes.value.confirmationKeyword,
      confirmedAt: confirmRes.value.confirmedAt,
      screeningFlag: item.screeningFlag as ScreeningFlag,
      screeningLabel: item.screeningLabel,
      createdAt: item.createdAt as string,
      updatedAt: item.updatedAt as string,
      isDemoData: true
    }
  };
}

export function projectToSyncRecordPayload(record: GrowthRecord): SyncRecordPayload {
  return {
    id: record.id,
    childName: record.childName,
    ageMonths: record.ageMonths,
    ageInputValue: record.ageInputValue,
    ageInputUnit: record.ageInputUnit,
    weightKg: record.weightKg,
    heightCm: record.heightCm,
    language: record.language,
    inputMode: record.inputMode,
    rawTranscript: record.rawTranscript,
    confirmationMethod: record.confirmationMethod,
    confirmationKeyword: record.confirmationKeyword,
    confirmedAt: record.confirmedAt,
    screeningFlag: record.screeningFlag,
    screeningLabel: record.screeningLabel,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    isDemoData: record.isDemoData
  };
}

export interface CanonicalSyncPayload {
  id: string;
  childName: string;
  ageMonths: number;
  ageInputValue: number;
  ageInputUnit: AgeUnit;
  weightKg: number;
  heightCm: number;
  language: AppLanguage;
  inputMode: InputMode;
  rawTranscript: string;
  confirmationMethod: ConfirmationMethod;
  confirmationKeyword: string | null;
  confirmedAtMs: number;
  screeningFlag: ScreeningFlag;
  screeningLabel: string;
  createdAtMs: number;
  updatedAtMs: number;
  isDemoData: true;
}

/**
 * Normalizes a SyncRecordPayload per SPEC.md 5.3C for equal-timestamp conflict detection.
 */
export function canonicalizeSyncRecordPayload(
  record: SyncRecordPayload
): CanonicalSyncPayload | null {
  const confirmedAtMs = parseStrictUtcMs(record.confirmedAt);
  const createdAtMs = parseStrictUtcMs(record.createdAt);
  const updatedAtMs = parseStrictUtcMs(record.updatedAt);
  if (confirmedAtMs === null || createdAtMs === null || updatedAtMs === null) {
    return null;
  }

  return {
    id: record.id.trim().toLowerCase(),
    childName: record.childName.normalize('NFKC').trim(),
    ageMonths: record.ageMonths,
    ageInputValue: record.ageInputValue,
    ageInputUnit: record.ageInputUnit,
    weightKg: record.weightKg,
    heightCm: record.heightCm,
    language: record.language,
    inputMode: record.inputMode,
    rawTranscript: record.rawTranscript.normalize('NFKC').trim(),
    confirmationMethod: record.confirmationMethod,
    confirmationKeyword:
      record.confirmationKeyword === null
        ? null
        : record.confirmationKeyword.normalize('NFKC').trim(),
    confirmedAtMs,
    screeningFlag: record.screeningFlag,
    screeningLabel: record.screeningLabel.normalize('NFKC').trim(),
    createdAtMs,
    updatedAtMs,
    isDemoData: record.isDemoData
  };
}

function strictFiniteNumbersEqual(a: number, b: number): boolean {
  return (
    typeof a === 'number' &&
    typeof b === 'number' &&
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Object.is(a, b)
  );
}

/**
 * Deterministic canonical comparison excluding server syncedAt and local queue fields (SPEC.md 5.3C).
 */
export function arePayloadsCanonicallyEqual(
  a: SyncRecordPayload,
  b: SyncRecordPayload
): boolean {
  const ca = canonicalizeSyncRecordPayload(a);
  const cb = canonicalizeSyncRecordPayload(b);
  if (!ca || !cb) {
    return false;
  }

  return (
    ca.id === cb.id &&
    ca.childName === cb.childName &&
    strictFiniteNumbersEqual(ca.ageMonths, cb.ageMonths) &&
    strictFiniteNumbersEqual(ca.ageInputValue, cb.ageInputValue) &&
    ca.ageInputUnit === cb.ageInputUnit &&
    strictFiniteNumbersEqual(ca.weightKg, cb.weightKg) &&
    strictFiniteNumbersEqual(ca.heightCm, cb.heightCm) &&
    ca.language === cb.language &&
    ca.inputMode === cb.inputMode &&
    ca.rawTranscript === cb.rawTranscript &&
    ca.confirmationMethod === cb.confirmationMethod &&
    ca.confirmationKeyword === cb.confirmationKeyword &&
    ca.confirmedAtMs === cb.confirmedAtMs &&
    ca.screeningFlag === cb.screeningFlag &&
    ca.screeningLabel === cb.screeningLabel &&
    ca.createdAtMs === cb.createdAtMs &&
    ca.updatedAtMs === cb.updatedAtMs &&
    ca.isDemoData === cb.isDemoData
  );
}
