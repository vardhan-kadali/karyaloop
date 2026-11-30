import {
  CONFIRMATION_KEYWORD_MAX_LENGTH,
  PRE_M7_SCREENING_FLAG,
  PRE_M7_SCREENING_LABEL,
  projectToSyncRecordPayload,
  validateConfirmationMetadata,
  validateSyncRecordPayload
} from '../../server/validation/syncValidation';
import { validateClientScreeningMetadata } from '../screening/demoScreening';
import type {
  CorrectionTargetMetadata,
  DraftConfirmationDetails,
  GrowthRecord,
  ScreeningFlag,
  ValidatedGrowthDraft
} from '../types/growth';
import {
  HEIGHT_CM_MAX,
  isValidUuidV4,
  parseStrictUtcMs,
  toCanonicalAgeMonths,
  validateChildName,
  validateRawTranscript,
  WEIGHT_KG_MAX
} from '../utils/growthValidation';
import type { KaryaLoopDB } from './db';

export {
  CONFIRMATION_KEYWORD_MAX_LENGTH,
  PRE_M7_SCREENING_FLAG,
  PRE_M7_SCREENING_LABEL,
  validateConfirmationMetadata
};

const VALID_LANGUAGES = new Set(['en', 'te', 'hi']);
const VALID_INPUT_MODES = new Set(['voice', 'sample_clip', 'typed']);
const SERVER_UPDATED_AT_NOTE_PATTERN = /\(serverUpdatedAt:\s*([^)]+)\)/;

/**
 * Extracts embedded serverUpdatedAt timestamp (ms) from a sanitized STALE_RECORD error note.
 */
export function extractServerUpdatedAtFromError(
  lastSyncError: string | null
): number | null {
  if (typeof lastSyncError !== 'string') {
    return null;
  }
  const match = SERVER_UPDATED_AT_NOTE_PATTERN.exec(lastSyncError);
  if (!match || !match[1]) {
    return null;
  }
  return parseStrictUtcMs(match[1].trim());
}

export type StorageValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export interface ExpectedCorrectionSnapshot {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export class StaleCorrectionConflictError extends Error {
  readonly code = 'STALE_CORRECTION' as const;

  constructor(
    message = 'The stored record changed after correction started. Reload the latest stored record and restart correction.'
  ) {
    super(message);
    this.name = 'StaleCorrectionConflictError';
  }
}

function numbersNearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-6;
}

/**
 * Checks whether a normalized draft has at least one meaningful field or transcript change
 * relative to the original failed record being corrected.
 */
export function hasCorrectedContentChanges(
  candidate: {
    childName: string;
    ageInputValue: number;
    ageInputUnit: GrowthRecord['ageInputUnit'];
    weightKg: number;
    heightCm: number;
    rawTranscript: string;
  },
  original: GrowthRecord
): boolean {
  const normCandidateName = candidate.childName.normalize('NFKC').trim();
  const normOrigName = original.childName.normalize('NFKC').trim();
  if (normCandidateName !== normOrigName) {
    return true;
  }

  if (candidate.ageInputUnit !== original.ageInputUnit) {
    return true;
  }

  if (!numbersNearlyEqual(candidate.ageInputValue, original.ageInputValue)) {
    return true;
  }

  if (!numbersNearlyEqual(candidate.weightKg, original.weightKg)) {
    return true;
  }

  if (!numbersNearlyEqual(candidate.heightCm, original.heightCm)) {
    return true;
  }

  const normCandidateTranscript = candidate.rawTranscript.normalize('NFKC').trim();
  const normOrigTranscript = original.rawTranscript.normalize('NFKC').trim();
  return normCandidateTranscript !== normOrigTranscript;
}

export interface ScreeningPersistenceMetadata {
  screeningFlag: ScreeningFlag;
  screeningLabel: string;
}

/**
 * Converts a confirmed draft and its explicit confirmation provenance into a GrowthRecord.
 * Timestamps derive from confirmation.confirmedAt so retries never regenerate timestamps.
 */
export function buildGrowthRecord(
  draft: ValidatedGrowthDraft,
  confirmation: DraftConfirmationDetails,
  screening?: ScreeningPersistenceMetadata
): StorageValidationResult<GrowthRecord> {
  if (!draft.confirmed || draft.saved !== false) {
    return {
      ok: false,
      error: 'Only a genuinely confirmed unsaved draft can be prepared for local storage.'
    };
  }

  const confirmRes = validateConfirmationMetadata(
    confirmation.confirmationMethod,
    confirmation.confirmationKeyword,
    confirmation.confirmedAt
  );
  if (!confirmRes.ok) {
    return confirmRes;
  }

  const screeningFlag = screening?.screeningFlag ?? PRE_M7_SCREENING_FLAG;
  const screeningLabel = screening?.screeningLabel ?? PRE_M7_SCREENING_LABEL;

  const candidate: GrowthRecord = {
    id: draft.id,
    childName: draft.childName,
    ageMonths: draft.ageMonths,
    ageInputValue: draft.ageInputValue,
    ageInputUnit: draft.ageInputUnit,
    weightKg: draft.weightKg,
    heightCm: draft.heightCm,
    language: draft.language,
    inputMode: draft.inputMode,
    rawTranscript: draft.rawTranscript,
    confirmationMethod: confirmRes.value.confirmationMethod,
    confirmationKeyword: confirmRes.value.confirmationKeyword,
    confirmedAt: confirmRes.value.confirmedAt,
    screeningFlag,
    screeningLabel,
    syncStatus: 'pending_sync',
    retryCount: 0,
    lastSyncError: null,
    lastSyncFailureCode: null,
    syncRetryable: true,
    createdAt: confirmRes.value.confirmedAt,
    updatedAt: confirmRes.value.confirmedAt,
    syncedAt: null,
    isDemoData: true
  };

  return validatePrePersistRecord(candidate);
}

/**
 * Validates common GrowthRecord content, confirmation, and timestamp invariants shared by
 * new records and corrected records before Dexie persistence.
 */
function validateCommonRecordFields(
  record: unknown
): StorageValidationResult<{
  record: Partial<GrowthRecord>;
  confirmedMs: number;
  createdMs: number;
  updatedMs: number;
}> {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { ok: false, error: 'Record payload must be a plain object.' };
  }

  const rec = record as Partial<GrowthRecord>;

  if (!isValidUuidV4(rec.id)) {
    return { ok: false, error: 'Record id must be a valid UUID v4 string.' };
  }

  if (rec.isDemoData !== true) {
    return {
      ok: false,
      error: 'Only synthetic demo records (isDemoData: true) may be saved.'
    };
  }

  const confirmRes = validateConfirmationMetadata(
    rec.confirmationMethod,
    rec.confirmationKeyword,
    rec.confirmedAt
  );
  if (!confirmRes.ok) {
    return confirmRes;
  }

  const nameRes =
    typeof rec.childName === 'string'
      ? validateChildName(rec.childName)
      : ({ ok: false, error: 'Child name is required.' } as const);
  if (!nameRes.ok) {
    return { ok: false, error: nameRes.error };
  }
  if (nameRes.value !== rec.childName) {
    return { ok: false, error: 'Child name must already be normalized and trimmed.' };
  }

  if (rec.ageInputUnit !== 'years' && rec.ageInputUnit !== 'months') {
    return { ok: false, error: 'Age unit must be "years" or "months".' };
  }
  if (
    typeof rec.ageInputValue !== 'number' ||
    !Number.isFinite(rec.ageInputValue) ||
    typeof rec.ageMonths !== 'number' ||
    !Number.isFinite(rec.ageMonths)
  ) {
    return { ok: false, error: 'Age values must be finite numbers.' };
  }
  const canonicalAge = toCanonicalAgeMonths(rec.ageInputValue, rec.ageInputUnit);
  if (!canonicalAge.ok) {
    return { ok: false, error: canonicalAge.error };
  }
  const ageMatches =
    rec.ageInputUnit === 'months'
      ? Math.abs(rec.ageMonths - canonicalAge.value) < 1e-6
      : rec.ageMonths === canonicalAge.value;
  if (!ageMatches) {
    return {
      ok: false,
      error: 'Canonical ageMonths does not match entered ageInputValue and ageInputUnit.'
    };
  }

  if (
    typeof rec.weightKg !== 'number' ||
    !Number.isFinite(rec.weightKg) ||
    rec.weightKg <= 0 ||
    rec.weightKg > WEIGHT_KG_MAX
  ) {
    return {
      ok: false,
      error: `Weight must be a finite number greater than 0 and at most ${WEIGHT_KG_MAX} kg.`
    };
  }

  if (
    typeof rec.heightCm !== 'number' ||
    !Number.isFinite(rec.heightCm) ||
    rec.heightCm <= 0 ||
    rec.heightCm > HEIGHT_CM_MAX
  ) {
    return {
      ok: false,
      error: `Height must be a finite number greater than 0 and at most ${HEIGHT_CM_MAX} cm.`
    };
  }

  if (typeof rec.rawTranscript !== 'string') {
    return { ok: false, error: 'rawTranscript must be a string.' };
  }
  const transcriptRes = validateRawTranscript(rec.rawTranscript);
  if (!transcriptRes.ok) {
    return { ok: false, error: transcriptRes.error };
  }

  if (typeof rec.language !== 'string' || !VALID_LANGUAGES.has(rec.language)) {
    return { ok: false, error: 'Language must be en, te, or hi.' };
  }

  if (typeof rec.inputMode !== 'string' || !VALID_INPUT_MODES.has(rec.inputMode)) {
    return { ok: false, error: 'inputMode must be voice, sample_clip, or typed.' };
  }

  const confirmedMs = parseStrictUtcMs(rec.confirmedAt);
  const createdMs = parseStrictUtcMs(rec.createdAt);
  const updatedMs = parseStrictUtcMs(rec.updatedAt);
  if (confirmedMs === null || createdMs === null || updatedMs === null) {
    return {
      ok: false,
      error: 'Record timestamps (confirmedAt, createdAt, updatedAt) must be valid UTC Z ISO-8601 strings.'
    };
  }
  if (updatedMs < createdMs || confirmedMs < createdMs) {
    return {
      ok: false,
      error: 'Record timestamps must satisfy createdAt <= confirmedAt and createdAt <= updatedAt.'
    };
  }

  const screeningRes = validateClientScreeningMetadata(
    rec.screeningFlag,
    rec.screeningLabel
  );
  if (!screeningRes.ok) {
    return screeningRes;
  }

  return {
    ok: true,
    value: {
      record: rec,
      confirmedMs,
      createdMs,
      updatedMs
    }
  };
}

/**
 * Full schema & confirmation defense-in-depth validator executed immediately prior to db.records.put().
 */
export function validatePrePersistRecord(
  record: unknown
): StorageValidationResult<GrowthRecord> {
  const commonRes = validateCommonRecordFields(record);
  if (!commonRes.ok) {
    return commonRes;
  }
  const rec = commonRes.value.record;

  if (
    rec.syncStatus !== 'pending_sync' ||
    rec.retryCount !== 0 ||
    rec.lastSyncError !== null ||
    rec.lastSyncFailureCode !== null ||
    rec.syncRetryable !== true ||
    rec.syncedAt !== null
  ) {
    return {
      ok: false,
      error: 'M5 records must initialize in unsynced pending_sync state.'
    };
  }

  return { ok: true, value: rec as GrowthRecord };
}

/**
 * Validates a corrected non-retryable failed record prior to transactional persistence.
 */
export function validateCorrectedRecordCandidate(
  record: unknown,
  expectedOriginal: GrowthRecord
): StorageValidationResult<GrowthRecord> {
  const commonRes = validateCommonRecordFields(record);
  if (!commonRes.ok) {
    return commonRes;
  }

  const rec = commonRes.value.record;
  if (rec.id !== expectedOriginal.id) {
    return {
      ok: false,
      error: 'Corrected record must preserve the original record UUID.'
    };
  }
  if (rec.createdAt !== expectedOriginal.createdAt) {
    return {
      ok: false,
      error: 'Corrected record must preserve the original createdAt timestamp.'
    };
  }

  const origUpdatedMs = parseStrictUtcMs(expectedOriginal.updatedAt);
  if (origUpdatedMs === null || commonRes.value.updatedMs <= origUpdatedMs) {
    return {
      ok: false,
      error: 'Corrected record updatedAt must be strictly greater than the original updatedAt.'
    };
  }

  if (
    rec.syncStatus !== 'pending_sync' ||
    typeof rec.retryCount !== 'number' ||
    !Number.isInteger(rec.retryCount) ||
    rec.retryCount < 0 ||
    rec.lastSyncError !== null ||
    rec.lastSyncFailureCode !== null ||
    rec.syncRetryable !== true ||
    rec.syncedAt !== null
  ) {
    return {
      ok: false,
      error: 'Corrected records must be re-queued as clean pending_sync records.'
    };
  }

  const candidate = rec as GrowthRecord;
  const syncPayloadCheck = validateSyncRecordPayload(
    projectToSyncRecordPayload(candidate)
  );
  if (!syncPayloadCheck.ok) {
    return { ok: false, error: syncPayloadCheck.error };
  }

  return { ok: true, value: candidate };
}

/**
 * Converts a confirmed correction draft into a re-queued GrowthRecord while preserving
 * id and createdAt and guaranteeing updatedAt > original updatedAt and any serverUpdatedAt.
 */
export function buildCorrectedGrowthRecord(
  draft: ValidatedGrowthDraft,
  confirmation: DraftConfirmationDetails,
  target: CorrectionTargetMetadata,
  screening?: ScreeningPersistenceMetadata
): StorageValidationResult<GrowthRecord> {
  if (!draft.confirmed || draft.saved !== false) {
    return {
      ok: false,
      error: 'Only a genuinely confirmed unsaved correction draft can be prepared for storage.'
    };
  }

  if (
    draft.id !== target.recordId ||
    target.recordId !== target.originalRecord.id
  ) {
    return {
      ok: false,
      error: 'Correction draft ID does not match target failed record ID.'
    };
  }

  if (
    !target.hasFieldEdits ||
    !hasCorrectedContentChanges(
      {
        childName: draft.childName,
        ageInputValue: draft.ageInputValue,
        ageInputUnit: draft.ageInputUnit,
        weightKg: draft.weightKg,
        heightCm: draft.heightCm,
        rawTranscript: draft.rawTranscript
      },
      target.originalRecord
    )
  ) {
    return {
      ok: false,
      error: 'Edit at least one growth field or transcript note before saving a correction.'
    };
  }

  const confirmRes = validateConfirmationMetadata(
    confirmation.confirmationMethod,
    confirmation.confirmationKeyword,
    confirmation.confirmedAt
  );
  if (!confirmRes.ok) {
    return confirmRes;
  }

  const confirmedMs = parseStrictUtcMs(confirmRes.value.confirmedAt);
  const origCreatedMs = parseStrictUtcMs(target.originalRecord.createdAt);
  const origUpdatedMs = parseStrictUtcMs(target.originalUpdatedAt);
  if (confirmedMs === null || origCreatedMs === null || origUpdatedMs === null) {
    return {
      ok: false,
      error: 'Original record timestamps are invalid UTC strings.'
    };
  }

  if (confirmedMs < origCreatedMs) {
    return {
      ok: false,
      error: 'Correction confirmation timestamp cannot precede the original record creation time.'
    };
  }

  const minFloorMs = Number.isFinite(target.minNextUpdatedAtMs)
    ? Math.trunc(target.minNextUpdatedAtMs)
    : origUpdatedMs + 1;
  const nextUpdatedMs = Math.max(confirmedMs, origUpdatedMs + 1, minFloorMs);
  const updatedAt = new Date(nextUpdatedMs).toISOString();

  const preservedRetryCount =
    typeof target.originalRecord.retryCount === 'number' &&
    Number.isInteger(target.originalRecord.retryCount) &&
    target.originalRecord.retryCount >= 0
      ? target.originalRecord.retryCount
      : 0;

  const screeningFlag = screening?.screeningFlag ?? target.originalRecord.screeningFlag;
  const screeningLabel = screening?.screeningLabel ?? target.originalRecord.screeningLabel;

  const candidate: GrowthRecord = {
    id: target.originalRecord.id,
    childName: draft.childName,
    ageMonths: draft.ageMonths,
    ageInputValue: draft.ageInputValue,
    ageInputUnit: draft.ageInputUnit,
    weightKg: draft.weightKg,
    heightCm: draft.heightCm,
    language: draft.language,
    inputMode: draft.inputMode,
    rawTranscript: draft.rawTranscript,
    confirmationMethod: confirmRes.value.confirmationMethod,
    confirmationKeyword: confirmRes.value.confirmationKeyword,
    confirmedAt: confirmRes.value.confirmedAt,
    screeningFlag,
    screeningLabel,
    syncStatus: 'pending_sync',
    retryCount: preservedRetryCount,
    lastSyncError: null,
    lastSyncFailureCode: null,
    syncRetryable: true,
    createdAt: target.originalRecord.createdAt,
    updatedAt,
    syncedAt: null,
    isDemoData: true
  };

  return validateCorrectedRecordCandidate(candidate, target.originalRecord);
}

/**
 * Formats Dexie / IndexedDB failures honestly without masking QuotaExceededError or blocked storage.
 */
export function formatStorageError(err: unknown): string {
  if (err && typeof err === 'object') {
    const maybeErr = err as { name?: string; message?: string; inner?: { name?: string; message?: string } };
    const name = maybeErr.inner?.name ?? maybeErr.name ?? '';
    const message = maybeErr.inner?.message ?? maybeErr.message ?? '';

    if (name === 'QuotaExceededError') {
      return 'Local browser storage quota exceeded. Free device space, then retry Save or edit draft fields.';
    }
    if (name === 'SecurityError' || name === 'InvalidStateError' || name === 'DatabaseClosedError') {
      return `Local IndexedDB storage is unavailable or blocked (${name}: ${message || 'access blocked'}). Your confirmed draft stays in memory for retry.`;
    }
    if (message) {
      return `Local storage save failed: ${message}`;
    }
  }
  return 'Local storage save failed unexpectedly. Your draft remains intact in memory.';
}

/**
 * Persists a validated, explicitly confirmed GrowthRecord idempotently via db.records.put().
 * Never claims success when IndexedDB rejects.
 */
export async function saveConfirmedRecord(
  db: KaryaLoopDB,
  record: GrowthRecord
): Promise<GrowthRecord> {
  const validation = validatePrePersistRecord(record);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  try {
    await db.records.put(validation.value);
    return validation.value;
  } catch (err) {
    throw new Error(formatStorageError(err), { cause: err });
  }
}

/**
 * Transactionally saves a corrected record only if the stored row still matches
 * the expected non-retryable failed snapshot (id, createdAt, updatedAt, sync_failed, syncRetryable === false).
 */
export async function saveCorrectedRecord(
  db: KaryaLoopDB,
  correctedRecord: GrowthRecord,
  expectedSnapshot: ExpectedCorrectionSnapshot
): Promise<GrowthRecord> {
  if (
    correctedRecord.id !== expectedSnapshot.id ||
    correctedRecord.createdAt !== expectedSnapshot.createdAt
  ) {
    throw new StaleCorrectionConflictError(
      'Correction snapshot mismatch. Reload the latest stored record before retrying.'
    );
  }

  const payloadCheck = validateSyncRecordPayload(
    projectToSyncRecordPayload(correctedRecord)
  );
  if (!payloadCheck.ok) {
    throw new Error(payloadCheck.error);
  }

  try {
    return await db.transaction('rw', db.records, async () => {
      const current = await db.records.get(expectedSnapshot.id);
      if (!current) {
        throw new StaleCorrectionConflictError(
          'This record was removed from local storage while editing. Reload the local records list.'
        );
      }

      if (current.syncStatus !== 'sync_failed' || current.syncRetryable !== false) {
        throw new StaleCorrectionConflictError(
          `This record is now "${current.syncStatus}" in local storage and is no longer awaiting manual correction. Reload the latest status.`
        );
      }

      if (
        current.createdAt !== expectedSnapshot.createdAt ||
        current.updatedAt !== expectedSnapshot.updatedAt
      ) {
        throw new StaleCorrectionConflictError(
          'A newer snapshot of this record exists in local storage. Reload the latest stored version and restart correction.'
        );
      }

      const candidateCheck = validateCorrectedRecordCandidate(correctedRecord, current);
      if (!candidateCheck.ok) {
        throw new Error(candidateCheck.error);
      }

      await db.records.put(candidateCheck.value);
      return candidateCheck.value;
    });
  } catch (err) {
    if (err instanceof StaleCorrectionConflictError) {
      throw err;
    }
    throw new Error(formatStorageError(err), { cause: err });
  }
}

/**
 * Hydrates all saved local GrowthRecord rows sorted newest-first across reloads/restarts.
 */
export async function listLocalGrowthRecords(
  db: KaryaLoopDB
): Promise<GrowthRecord[]> {
  try {
    return await db.records.orderBy('createdAt').reverse().toArray();
  } catch (err) {
    throw new Error(formatStorageError(err), { cause: err });
  }
}
