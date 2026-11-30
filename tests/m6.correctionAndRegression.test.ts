import fs from 'node:fs/promises';
import http, { type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import { createJsonRecordStore } from '../server/store/jsonStore';
import { createInitialWorkflowState, entryPipelineReducer } from '../src/state/entryPipeline';
import { createKaryaLoopDb, KARYALOOP_DB_NAME, type KaryaLoopDB } from '../src/storage/db';
import {
  buildCorrectedGrowthRecord,
  buildGrowthRecord,
  formatStorageError,
  hasCorrectedContentChanges,
  PRE_M7_SCREENING_FLAG,
  PRE_M7_SCREENING_LABEL,
  saveConfirmedRecord,
  saveCorrectedRecord,
  StaleCorrectionConflictError,
  validateCorrectedRecordCandidate,
  validatePrePersistRecord
} from '../src/storage/growthStorage';
import {
  recoverInterruptedSyncingRecords,
  syncPendingRecords,
  type WebLockManagerLike
} from '../src/storage/syncManager';
import type { GrowthRecord } from '../src/types/growth';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';
const BATCH_SEED = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const TS_CREATED = '2026-11-29T06:00:00.000Z';
const TS_UPDATED = '2026-11-29T07:00:00.000Z';
const TS_SERVER = '2026-11-29T09:00:00.000Z';
const TS_RECONFIRM = '2026-11-29T08:00:00.000Z'; // earlier than TS_SERVER to test floor enforcement

const openedDbs: KaryaLoopDB[] = [];
const openServers: Server[] = [];
const tempDirs: string[] = [];

function makeDb(): KaryaLoopDB {
  const db = createKaryaLoopDb(KARYALOOP_DB_NAME, {
    indexedDB: new IDBFactory(),
    IDBKeyRange
  });
  openedDbs.push(db);
  return db;
}

const grantedWebLocks: WebLockManagerLike = {
  request: async (name, options, callback) => callback({ name, mode: options.mode ?? 'exclusive' })
};

function makeFailedRecord(overrides: Partial<GrowthRecord> = {}): GrowthRecord {
  return {
    id: ID_1,
    childName: 'Demo Ananya',
    ageMonths: 24,
    ageInputValue: 2,
    ageInputUnit: 'years',
    weightKg: 11.5,
    heightCm: 86.2,
    language: 'te',
    inputMode: 'sample_clip',
    rawTranscript: 'Demo Ananya 2 years 11.5 kg 86.2 cm',
    confirmationMethod: 'voice',
    confirmationKeyword: 'Avunu',
    confirmedAt: TS_CREATED,
    screeningFlag: PRE_M7_SCREENING_FLAG,
    screeningLabel: PRE_M7_SCREENING_LABEL,
    syncStatus: 'sync_failed',
    retryCount: 2,
    lastSyncError: `Older updatedAt rejected. (serverUpdatedAt: ${TS_SERVER})`,
    lastSyncFailureCode: 'STALE_RECORD',
    syncRetryable: false,
    createdAt: TS_CREATED,
    updatedAt: TS_UPDATED,
    syncedAt: null,
    isDemoData: true,
    ...overrides
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (openedDbs.length > 0) {
    openedDbs.pop()!.close();
  }
  while (openServers.length > 0) {
    const srv = openServers.pop()!;
    if (srv.listening) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('M6 Step 5 Correction Workflow — Eligibility, Diffing & Confirmation', () => {
  it('1. restricts START_CORRECTION strictly to nonretryable sync_failed records and computes server timestamp floor', () => {
    const initial = createInitialWorkflowState(ID_2, 'en');

    for (const ineligible of [
      makeFailedRecord({ syncStatus: 'pending_sync', syncRetryable: true }),
      makeFailedRecord({ syncStatus: 'syncing', syncRetryable: true }),
      makeFailedRecord({ syncStatus: 'synced', syncedAt: TS_SERVER }),
      makeFailedRecord({ syncStatus: 'sync_failed', syncRetryable: true, lastSyncFailureCode: 'INTERNAL_ERROR' })
    ]) {
      const next = entryPipelineReducer(initial, {
        type: 'START_CORRECTION',
        record: ineligible
      });
      expect(next).toBe(initial);
    }

    const failed = makeFailedRecord();
    const started = entryPipelineReducer(initial, {
      type: 'START_CORRECTION',
      record: failed
    });
    expect(started.status).toBe('needs_review');
    expect(started.draftId).toBe(ID_1);
    expect(started.saveErrorCode).toBeNull();
    expect(started.correctionTarget).toEqual({
      recordId: ID_1,
      originalRecord: failed,
      originalUpdatedAt: TS_UPDATED,
      minNextUpdatedAtMs: Date.parse(TS_SERVER) + 1,
      hasFieldEdits: false
    });
  });

  it('2. requires actual normalized field or transcript edits and blocks reverted/whitespace no-ops', () => {
    const failed = makeFailedRecord();
    let state = entryPipelineReducer(createInitialWorkflowState(ID_2, 'te'), {
      type: 'START_CORRECTION',
      record: failed
    });

    // Formatting/whitespace changes are normalized no-ops
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: ' 11.50 '
    });
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'childName',
      value: '  Demo Ananya  '
    });
    expect(state.correctionTarget?.hasFieldEdits).toBe(false);

    const noOpStage = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });
    expect(noOpStage.status).toBe('needs_review');
    expect(noOpStage.validatedDraft).toBeNull();
    expect(noOpStage.rejectionNote).toMatch(/No normalized field or transcript changes/i);

    // Edit and revert back -> still blocked
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '12.4'
    });
    expect(state.correctionTarget?.hasFieldEdits).toBe(true);
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '11.5'
    });
    expect(state.correctionTarget?.hasFieldEdits).toBe(false);
    expect(entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' }).status).toBe(
      'needs_review'
    );

    // Transcript-only genuine change unlocks review
    const transcriptOnly = entryPipelineReducer(state, {
      type: 'UPDATE_TRANSCRIPT',
      rawTranscript: 'Demo Ananya 2 years 11.5 kg 86.2 cm corrected note'
    });
    expect(transcriptOnly.correctionTarget?.hasFieldEdits).toBe(true);
    const stagedTranscript = entryPipelineReducer(transcriptOnly, {
      type: 'VALIDATE_AND_STAGE_REVIEW'
    });
    expect(stagedTranscript.status).toBe('draft_validated_unconfirmed');

    // Shared normalized check directly rejects identical payload
    expect(
      hasCorrectedContentChanges(
        {
          childName: '  Demo Ananya ',
          ageInputValue: 2,
          ageInputUnit: 'years',
          weightKg: 11.5,
          heightCm: 86.2,
          rawTranscript: failed.rawTranscript
        },
        failed
      )
    ).toBe(false);
  });

  it('3. enforces complete M4 read-back + confirmation and guarantees updatedAt > original and serverUpdatedAt', () => {
    const failed = makeFailedRecord({ retryCount: 2 });
    let state = entryPipelineReducer(createInitialWorkflowState(ID_2, 'te'), {
      type: 'START_CORRECTION',
      record: failed
    });
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '12.6'
    });
    state = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });
    expect(state.status).toBe('draft_validated_unconfirmed');

    // Cannot bypass M4 read-back/confirmation to save
    expect(entryPipelineReducer(state, { type: 'START_SAVE' })).toBe(state);

    state = entryPipelineReducer(state, { type: 'START_READBACK', readbackText: 'Read-back' });
    expect(state.status).toBe('speaking_readback');
    state = entryPipelineReducer(state, {
      type: 'COMPLETE_READBACK',
      outcome: 'completed',
      reason: null,
      voiceLangUsed: 'te-IN'
    });
    expect(state.status).toBe('awaiting_confirmation');

    state = entryPipelineReducer(state, {
      type: 'CONFIRM_DRAFT',
      method: 'voice',
      keyword: 'అవును',
      confirmedAt: TS_RECONFIRM // earlier than TS_SERVER (08:00 < 09:00)
    });
    expect(state.status).toBe('confirmed_unsaved');

    state = entryPipelineReducer(state, { type: 'START_SAVE' });
    expect(state.status).toBe('saving');
    const pending = state.pendingRecord!;
    expect(pending.id).toBe(ID_1);
    expect(pending.createdAt).toBe(TS_CREATED);
    expect(pending.retryCount).toBe(2);
    expect(pending.syncStatus).toBe('pending_sync');
    expect(pending.syncRetryable).toBe(true);
    expect(pending.lastSyncError).toBeNull();
    expect(pending.lastSyncFailureCode).toBeNull();
    expect(pending.syncedAt).toBeNull();
    expect(pending.confirmationKeyword).toBe('అవును');
    expect(Date.parse(pending.updatedAt)).toBeGreaterThan(Date.parse(TS_UPDATED));
    expect(Date.parse(pending.updatedAt)).toBeGreaterThan(Date.parse(TS_SERVER));
    expect(pending.updatedAt).toBe(new Date(Date.parse(TS_SERVER) + 1).toISOString());

    // Direct helper check rejects unconfirmed draft
    const unconfirmedAttempt = buildCorrectedGrowthRecord(
      { ...state.validatedDraft!, confirmed: false },
      state.confirmation!,
      state.correctionTarget!
    );
    expect(unconfirmedAttempt.ok).toBe(false);
    expect(validateCorrectedRecordCandidate(pending, failed).ok).toBe(true);
  });
});

describe('M6 Step 5 Transactional Stale Conflict Guards, End-to-End Sync & M1-M5 Regressions', () => {
  it('4. detects stale live DB state in saveCorrectedRecord() and locks reducer against blind retry or edits', async () => {
    const db = makeDb();
    const orig = makeFailedRecord();
    await db.records.put(orig);

    let state = entryPipelineReducer(createInitialWorkflowState(ID_2, 'te'), {
      type: 'START_CORRECTION',
      record: orig
    });
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'heightCm',
      value: '89.0'
    });
    state = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });
    state = entryPipelineReducer(state, { type: 'START_READBACK', readbackText: 'Summary' });
    state = entryPipelineReducer(state, {
      type: 'COMPLETE_READBACK',
      outcome: 'skipped',
      reason: 'Skipped',
      voiceLangUsed: null
    });
    state = entryPipelineReducer(state, {
      type: 'CONFIRM_DRAFT',
      method: 'button',
      keyword: null,
      confirmedAt: TS_SERVER
    });
    state = entryPipelineReducer(state, { type: 'START_SAVE' });
    const candidate = state.pendingRecord!;

    // Scenario A: DB record updated to a newer updatedAt externally while editing
    await db.records.update(ID_1, { updatedAt: '2026-11-29T07:30:00.000Z' });
    await expect(
      saveCorrectedRecord(db, candidate, {
        id: ID_1,
        createdAt: TS_CREATED,
        updatedAt: TS_UPDATED
      })
    ).rejects.toThrow(StaleCorrectionConflictError);
    // Stored record remains preserved
    expect((await db.records.get(ID_1))?.heightCm).toBe(86.2);

    // Scenario B: Record became synced concurrently
    await db.records.update(ID_1, {
      updatedAt: TS_UPDATED,
      syncStatus: 'synced',
      syncedAt: TS_SERVER
    });
    await expect(
      saveCorrectedRecord(db, candidate, {
        id: ID_1,
        createdAt: TS_CREATED,
        updatedAt: TS_UPDATED
      })
    ).rejects.toThrow(StaleCorrectionConflictError);

    // Scenario C: Record deleted
    await db.records.delete(ID_1);
    await expect(
      saveCorrectedRecord(db, candidate, {
        id: ID_1,
        createdAt: TS_CREATED,
        updatedAt: TS_UPDATED
      })
    ).rejects.toThrow(StaleCorrectionConflictError);

    // Dispatch SAVE_FAILED with STALE_CORRECTION -> locks retry/edit/mutations completely
    const staleState = entryPipelineReducer(state, {
      type: 'SAVE_FAILED',
      error: 'A newer snapshot exists.',
      conflictType: 'STALE_CORRECTION'
    });
    expect(staleState.status).toBe('save_error');
    expect(staleState.saveErrorCode).toBe('STALE_CORRECTION');

    expect(entryPipelineReducer(staleState, { type: 'RETRY_SAVE' })).toBe(staleState);
    expect(entryPipelineReducer(staleState, { type: 'EDIT_SAVE_ERROR_DRAFT' })).toBe(staleState);
    expect(
      entryPipelineReducer(staleState, { type: 'UPDATE_FIELD', field: 'weightKg', value: '13.1' })
    ).toBe(staleState);
    expect(entryPipelineReducer(staleState, { type: 'UPDATE_AGE_UNIT', ageInputUnit: 'months' })).toBe(
      staleState
    );
    expect(
      entryPipelineReducer(staleState, { type: 'UPDATE_TRANSCRIPT', rawTranscript: 'blocked' })
    ).toBe(staleState);
    expect(entryPipelineReducer(staleState, { type: 'SET_LANGUAGE', language: 'en' })).toBe(
      staleState
    );
    expect(entryPipelineReducer(staleState, { type: 'VALIDATE_AND_STAGE_REVIEW' })).toBe(
      staleState
    );

    // Cancel clears correction and returns to fresh draft cleanly
    const cancelled = entryPipelineReducer(staleState, {
      type: 'CANCEL_CORRECTION',
      draftId: ID_3
    });
    expect(cancelled.status).toBe('idle');
    expect(cancelled.draftId).toBe(ID_3);
    expect(cancelled.correctionTarget).toBeNull();
    expect(cancelled.saveErrorCode).toBeNull();
  });

  it('5. excludes active correction from sync/recovery and syncs corrected record cleanly to live Express server on STALE_RECORD', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'karyaloop-m6-e2e-'));
    tempDirs.push(tmpDir);
    const dataFilePath = path.join(tmpDir, 'server-records.json');
    const store = createJsonRecordStore({ dataFilePath });

    // Pre-populate server store with newer updatedAt (TS_SERVER) for ID_1
    await store.syncBatch({
      batchId: BATCH_SEED,
      clientTimestamp: TS_SERVER,
      records: [
        {
          id: ID_1,
          childName: 'Demo Ananya',
          ageMonths: 24,
          ageInputValue: 2,
          ageInputUnit: 'years',
          weightKg: 10.2,
          heightCm: 86.2,
          language: 'te',
          inputMode: 'sample_clip',
          rawTranscript: 'Demo Ananya 2 years 10.2 kg 86.2 cm',
          confirmationMethod: 'voice',
          confirmationKeyword: 'Avunu',
          confirmedAt: TS_CREATED,
          screeningFlag: PRE_M7_SCREENING_FLAG,
          screeningLabel: PRE_M7_SCREENING_LABEL,
          createdAt: TS_CREATED,
          updatedAt: TS_SERVER,
          isDemoData: true
        }
      ]
    });

    const app = createApp({ store, isProdStatic: false });
    const server = http.createServer(app);
    openServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    const syncUrl = `http://127.0.0.1:${addr.port}/api/sync`;

    const db = makeDb();
    // Seed client with older pending_sync record for ID_1
    await db.records.put({
      ...makeFailedRecord({
        weightKg: 10.9,
        syncStatus: 'pending_sync',
        syncRetryable: true,
        retryCount: 0,
        lastSyncError: null,
        lastSyncFailureCode: null,
        updatedAt: TS_UPDATED
      })
    });

    // Step A: initial sync gets STALE_RECORD from live server -> client marks nonretryable sync_failed
    const firstSync = await syncPendingRecords({
      db,
      endpoint: syncUrl,
      navigatorLocks: grantedWebLocks
    });
    expect(firstSync.nonRetryableFailedCount).toBe(1);
    const failedLive = (await db.records.get(ID_1))!;
    expect(failedLive.syncStatus).toBe('sync_failed');
    expect(failedLive.syncRetryable).toBe(false);
    expect(failedLive.lastSyncFailureCode).toBe('STALE_RECORD');

    // Step B: enter correction + hold exclusion -> sync and recovery must skip ID_1
    let state = entryPipelineReducer(createInitialWorkflowState(ID_2, 'te'), {
      type: 'START_CORRECTION',
      record: failedLive
    });
    expect(
      await syncPendingRecords({
        db,
        endpoint: syncUrl,
        navigatorLocks: grantedWebLocks,
        excludedRecordIds: [ID_1]
      })
    ).toMatchObject({ executed: true, attemptedCount: 0 });
    expect(
      await recoverInterruptedSyncingRecords({
        db,
        navigatorLocks: grantedWebLocks,
        excludedRecordIds: [ID_1]
      })
    ).toMatchObject({ executed: true, recoveredCount: 0 });

    // Edit, read-back, confirm, save atomically
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '11.8'
    });
    state = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });
    state = entryPipelineReducer(state, { type: 'START_READBACK', readbackText: 'Read-back' });
    state = entryPipelineReducer(state, {
      type: 'COMPLETE_READBACK',
      outcome: 'completed',
      reason: null,
      voiceLangUsed: 'te-IN'
    });
    state = entryPipelineReducer(state, {
      type: 'CONFIRM_DRAFT',
      method: 'voice',
      keyword: 'Avunu',
      confirmedAt: TS_RECONFIRM
    });
    state = entryPipelineReducer(state, { type: 'START_SAVE' });
    expect(state.status).toBe('saving');

    const persisted = await saveCorrectedRecord(db, state.pendingRecord!, {
      id: ID_1,
      createdAt: TS_CREATED,
      updatedAt: TS_UPDATED
    });
    state = entryPipelineReducer(state, {
      type: 'SAVE_SUCCEEDED',
      savedRecord: persisted,
      nextDraftId: ID_3
    });
    expect(state.status).toBe('saved_local');
    expect(state.correctionTarget).toBeNull();
    expect(persisted.syncStatus).toBe('pending_sync');

    // Step C: exclusion released -> immediate sync succeeds with server status 'updated'
    const secondSync = await syncPendingRecords({
      db,
      endpoint: syncUrl,
      navigatorLocks: grantedWebLocks,
      excludedRecordIds: []
    });
    expect(secondSync).toMatchObject({
      executed: true,
      attemptedCount: 1,
      syncedCount: 1,
      failedCount: 0
    });

    const finalClientRow = await db.records.get(ID_1);
    expect(finalClientRow?.syncStatus).toBe('synced');
    expect(finalClientRow?.weightKg).toBe(11.8);
    expect(finalClientRow?.createdAt).toBe(TS_CREATED);

    const serverRecords = await store.listRecords();
    expect(serverRecords.count).toBe(1);
    expect(serverRecords.records[0]).toMatchObject({
      id: ID_1,
      createdAt: TS_CREATED,
      weightKg: 11.8
    });
  });

  it('6. preserves normal M1-M5 workflow, retryCount === 0 guards, and STORAGE_ERROR RETRY_SAVE behavior', async () => {
    const db = makeDb();

    // New M5 state initializes saveErrorCode === null and correctionTarget === null
    let state = createInitialWorkflowState(ID_1, 'en');
    expect(state.saveErrorCode).toBeNull();
    expect(state.correctionTarget).toBeNull();

    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'childName',
      value: 'Demo Raju'
    });
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'ageInputValue',
      value: '18'
    });
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '10.1'
    });
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'heightCm',
      value: '80.5'
    });
    state = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });
    state = entryPipelineReducer(state, { type: 'START_READBACK', readbackText: 'Summary' });
    state = entryPipelineReducer(state, {
      type: 'COMPLETE_READBACK',
      outcome: 'completed',
      reason: null,
      voiceLangUsed: 'en-IN'
    });
    state = entryPipelineReducer(state, {
      type: 'CONFIRM_DRAFT',
      method: 'button',
      keyword: null,
      confirmedAt: TS_CREATED
    });
    state = entryPipelineReducer(state, { type: 'START_SAVE' });

    const newRec = state.pendingRecord!;
    expect(validatePrePersistRecord(newRec).ok).toBe(true);
    expect(validatePrePersistRecord({ ...newRec, retryCount: 1 }).ok).toBe(false);

    const quotaErr = Object.assign(new Error('Quota full'), { name: 'QuotaExceededError' });
    const putSpy = vi.spyOn(db.records, 'put').mockRejectedValueOnce(quotaErr);
    await expect(saveConfirmedRecord(db, newRec)).rejects.toThrow(/quota exceeded/i);
    putSpy.mockRestore();

    state = entryPipelineReducer(state, {
      type: 'SAVE_FAILED',
      error: formatStorageError(quotaErr),
      conflictType: 'STORAGE_ERROR'
    });
    expect(state.status).toBe('save_error');
    expect(state.saveErrorCode).toBe('STORAGE_ERROR');

    state = entryPipelineReducer(state, { type: 'RETRY_SAVE' });
    expect(state.status).toBe('saving');
    const saved = await saveConfirmedRecord(db, state.pendingRecord!);
    expect(saved.syncStatus).toBe('pending_sync');
    expect(saved.retryCount).toBe(0);

    // Corrected record with retryCount >= 1 also retries cleanly after STORAGE_ERROR
    const corrDb = makeDb();
    const origFailed = makeFailedRecord({ id: ID_2, retryCount: 3 });
    await corrDb.records.put(origFailed);

    const draftBuilt = buildGrowthRecord(
      { ...state.validatedDraft!, id: ID_2, confirmed: true, saved: false },
      { confirmationMethod: 'button', confirmationKeyword: null, confirmedAt: TS_CREATED }
    );
    expect(draftBuilt.ok).toBe(true);

    let corrState = entryPipelineReducer(createInitialWorkflowState(ID_3, 'te'), {
      type: 'START_CORRECTION',
      record: origFailed
    });
    corrState = entryPipelineReducer(corrState, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '12.9'
    });
    corrState = entryPipelineReducer(corrState, { type: 'VALIDATE_AND_STAGE_REVIEW' });
    corrState = entryPipelineReducer(corrState, { type: 'START_READBACK', readbackText: 'Summary' });
    corrState = entryPipelineReducer(corrState, {
      type: 'COMPLETE_READBACK',
      outcome: 'skipped',
      reason: 'Skipped',
      voiceLangUsed: null
    });
    corrState = entryPipelineReducer(corrState, {
      type: 'CONFIRM_DRAFT',
      method: 'button',
      keyword: null,
      confirmedAt: TS_SERVER
    });
    corrState = entryPipelineReducer(corrState, { type: 'START_SAVE' });
    corrState = entryPipelineReducer(corrState, {
      type: 'SAVE_FAILED',
      error: 'Temporary IDB error',
      conflictType: 'STORAGE_ERROR'
    });

    // RETRY_SAVE succeeds for STORAGE_ERROR even when retryCount === 3
    corrState = entryPipelineReducer(corrState, { type: 'RETRY_SAVE' });
    expect(corrState.status).toBe('saving');
    const persistedCorr = await saveCorrectedRecord(corrDb, corrState.pendingRecord!, {
      id: ID_2,
      createdAt: TS_CREATED,
      updatedAt: TS_UPDATED
    });
    expect(persistedCorr.retryCount).toBe(3);
    expect(persistedCorr.syncStatus).toBe('pending_sync');
  });
});
