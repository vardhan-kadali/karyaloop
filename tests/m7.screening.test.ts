import fs from 'node:fs/promises';
import http, { type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { createJsonRecordStore } from '../server/store/jsonStore';
import { validateSyncRecordPayload } from '../server/validation/syncValidation';
import {
  DEMO_OK_SCREENING_LABEL,
  DEMO_REVIEW_SCREENING_LABEL,
  DEMO_SCREENING_DISCLAIMER_SUBTEXT,
  DEMO_SCREENING_DISCLAIMER_TITLE,
  describePersistedScreening,
  evaluateDemoScreening,
  validateClientScreeningMetadata
} from '../src/screening/demoScreening';
import { createInitialWorkflowState, entryPipelineReducer } from '../src/state/entryPipeline';
import { createKaryaLoopDb, KARYALOOP_DB_NAME, type KaryaLoopDB } from '../src/storage/db';
import {
  buildGrowthRecord,
  listLocalGrowthRecords,
  PRE_M7_SCREENING_FLAG,
  PRE_M7_SCREENING_LABEL,
  saveConfirmedRecord,
  saveCorrectedRecord,
  validatePrePersistRecord
} from '../src/storage/growthStorage';
import { syncPendingRecords, type WebLockManagerLike } from '../src/storage/syncManager';
import type { GrowthRecord } from '../src/types/growth';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';
const ID_4 = '44444444-4444-4444-8444-444444444444';

const TS_1 = '2026-11-29T06:00:00.000Z';
const TS_2 = '2026-11-29T07:00:00.000Z';
const TS_3 = '2026-11-29T08:00:00.000Z';

const openedDbs: KaryaLoopDB[] = [];
const openServers: Server[] = [];
const tempDirs: string[] = [];

const grantedWebLocks: WebLockManagerLike = {
  request: async (name, options, callback) => callback({ name, mode: options.mode ?? 'exclusive' })
};

function makeFakeDb(factory = new IDBFactory()): KaryaLoopDB {
  const db = createKaryaLoopDb(KARYALOOP_DB_NAME, {
    indexedDB: factory,
    IDBKeyRange
  });
  openedDbs.push(db);
  return db;
}

function fillValidFields(
  draftId: string,
  demoReviewRequested = false
) {
  let state = createInitialWorkflowState(draftId, 'te');
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'childName',
    value: 'Demo Ananya'
  });
  state = entryPipelineReducer(state, { type: 'UPDATE_AGE_UNIT', ageInputUnit: 'years' });
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'ageInputValue',
    value: '3'
  });
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'weightKg',
    value: '11.5'
  });
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'heightCm',
    value: '120'
  });
  if (demoReviewRequested) {
    state = entryPipelineReducer(state, {
      type: 'SET_DEMO_REVIEW_REQUESTED',
      demoReviewRequested: true
    });
  }
  return state;
}

function advanceAndSaveInReducer(
  draftId: string,
  demoReviewRequested: boolean,
  confirmedAt: string
) {
  let state = fillValidFields(draftId, demoReviewRequested);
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
    confirmedAt
  });
  state = entryPipelineReducer(state, { type: 'START_SAVE' });
  return state;
}

afterEach(async () => {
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

describe('M7 Pure Synthetic DEMO ONLY Alert Rule & Metadata Validation', () => {
  it('1. evaluates Q1 Option B toggle deterministically with required non-clinical disclaimers', () => {
    const off1 = evaluateDemoScreening({ demoReviewRequested: false });
    const off2 = evaluateDemoScreening({ demoReviewRequested: false });
    expect(off1).toEqual(off2);
    expect(off1).toEqual({
      screeningFlag: 'demo_ok',
      screeningLabel: DEMO_OK_SCREENING_LABEL,
      disclaimerTitle: DEMO_SCREENING_DISCLAIMER_TITLE,
      disclaimerText: DEMO_SCREENING_DISCLAIMER_SUBTEXT,
      triggerReason: 'Default synthetic demo state (demo alert toggle off).',
      isAlert: false
    });

    const on = evaluateDemoScreening({ demoReviewRequested: true });
    expect(on).toEqual({
      screeningFlag: 'demo_review',
      screeningLabel: DEMO_REVIEW_SCREENING_LABEL,
      disclaimerTitle: DEMO_SCREENING_DISCLAIMER_TITLE,
      disclaimerText: DEMO_SCREENING_DISCLAIMER_SUBTEXT,
      triggerReason:
        'Triggered by explicit "Mark for Demo Review" UI demo toggle (non-clinical workflow simulation).',
      isAlert: true
    });

    // Strictly non-clinical: zero medical diagnosis or WHO terminology
    const forbiddenTerms = /\b(underweight|stunted|wasted|sam|mam|z-score|malnourished|normal|healthy|diagnosis)\b/i;
    for (const evaluation of [off1, on]) {
      expect(evaluation.disclaimerTitle).toBe('DEMO ONLY — NOT FOR CLINICAL USE');
      expect(evaluation.screeningLabel).toContain('DEMO ONLY');
      expect(evaluation.screeningLabel.length).toBeLessThanOrEqual(200);
      expect(forbiddenTerms.test(evaluation.screeningLabel)).toBe(false);
      expect(forbiddenTerms.test(evaluation.triggerReason)).toBe(false);
    }

    expect(describePersistedScreening('demo_review', on.screeningLabel)).toMatchObject({
      badgeLabel: 'DEMO ALERT',
      isAlert: true,
      isUnscreenedLegacy: false,
      disclaimerTitle: DEMO_SCREENING_DISCLAIMER_TITLE
    });
    expect(describePersistedScreening('demo_ok', off1.screeningLabel)).toMatchObject({
      badgeLabel: 'DEMO CLEAR',
      isAlert: false,
      isUnscreenedLegacy: false
    });
    expect(describePersistedScreening(PRE_M7_SCREENING_FLAG, PRE_M7_SCREENING_LABEL)).toMatchObject({
      badgeLabel: 'LEGACY UNSCREENED',
      isAlert: false,
      isUnscreenedLegacy: true
    });
  });

  it('2. validates screeningFlag and screeningLabel bounds cleanly across client storage and server rules', () => {
    expect(validateClientScreeningMetadata('demo_ok', DEMO_OK_SCREENING_LABEL).ok).toBe(true);
    expect(validateClientScreeningMetadata('demo_review', DEMO_REVIEW_SCREENING_LABEL).ok).toBe(true);
    expect(
      validateClientScreeningMetadata(PRE_M7_SCREENING_FLAG, PRE_M7_SCREENING_LABEL).ok
    ).toBe(true);

    // Invalid flag / missing DEMO ONLY / >200 char / non-string / invalid unscreened label
    const badCases: Array<[unknown, unknown]> = [
      ['clinical_alert', 'DEMO ONLY — bad flag'],
      ['demo_review', 'Alert without required prefix'],
      ['demo_ok', '   '],
      ['demo_ok', `DEMO ONLY ${'x'.repeat(195)}`],
      ['demo_review', 12345],
      ['unscreened', 'Tampered unscreened label']
    ];
    for (const [flag, label] of badCases) {
      expect(validateClientScreeningMetadata(flag, label).ok).toBe(false);
    }

    // Confirm record builders and pre-persist validators enforce identical bounds
    const staged = advanceAndSaveInReducer(ID_1, true, TS_1);
    const rec = staged.pendingRecord!;
    expect(validatePrePersistRecord(rec).ok).toBe(true);
    expect(
      validatePrePersistRecord({ ...rec, screeningLabel: 'Missing required disclaimer' }).ok
    ).toBe(false);
    expect(
      validateSyncRecordPayload({
        ...rec,
        screeningLabel: 'Missing required disclaimer'
      }).ok
    ).toBe(false);
  });
});

describe('M7 Reducer Workflow, Non-Bypass Correction & Non-Blocking Persistence/Sync', () => {
  it('3. preserves exact M1 validatedDraft shape, clears confirmation on toggle change, and respects locks', () => {
    const initial = createInitialWorkflowState(ID_1, 'en');
    expect(initial.demoReviewRequested).toBe(false);
    expect(initial.demoScreening).toBeNull();

    let state = fillValidFields(ID_1, false);
    state = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });
    expect(state.demoScreening?.screeningFlag).toBe('demo_ok');
    expect(Object.keys(state.validatedDraft!).sort()).toEqual(
      [
        'ageInputUnit',
        'ageInputValue',
        'ageMonths',
        'childName',
        'confirmed',
        'heightCm',
        'id',
        'inputMode',
        'isDemoData',
        'language',
        'rawTranscript',
        'saved',
        'weightKg'
      ].sort()
    );

    // Toggling Mark for Demo Review while awaiting confirmation resets to needs_review cleanly
    state = entryPipelineReducer(state, { type: 'START_READBACK', readbackText: 'Summary' });
    state = entryPipelineReducer(state, {
      type: 'COMPLETE_READBACK',
      outcome: 'skipped',
      reason: 'Skipped',
      voiceLangUsed: null
    });
    expect(state.status).toBe('awaiting_confirmation');

    const toggled = entryPipelineReducer(state, {
      type: 'SET_DEMO_REVIEW_REQUESTED',
      demoReviewRequested: true
    });
    expect(toggled.status).toBe('needs_review');
    expect(toggled.demoReviewRequested).toBe(true);
    expect(toggled.demoScreening).toBeNull();
    expect(toggled.validatedDraft).toBeNull();
    expect(toggled.priorReviewCleared).toBe(true);

    // Locked during saving, saved_local, and STALE_CORRECTION save_error
    const saving = advanceAndSaveInReducer(ID_2, false, TS_1);
    expect(saving.status).toBe('saving');
    expect(
      entryPipelineReducer(saving, {
        type: 'SET_DEMO_REVIEW_REQUESTED',
        demoReviewRequested: true
      })
    ).toBe(saving);

    const staleErr = entryPipelineReducer(saving, {
      type: 'SAVE_FAILED',
      error: 'Stale snapshot',
      conflictType: 'STALE_CORRECTION'
    });
    expect(
      entryPipelineReducer(staleErr, {
        type: 'SET_DEMO_REVIEW_REQUESTED',
        demoReviewRequested: true
      })
    ).toBe(staleErr);
  });

  it('4. changing the demo toggle alone NEVER bypasses M6 normalized growth-field/transcript change check during correction', async () => {
    const db = makeFakeDb();
    const failedPreM7Record: GrowthRecord = {
      id: ID_1,
      childName: 'Demo Ananya',
      ageMonths: 36,
      ageInputValue: 3,
      ageInputUnit: 'years',
      weightKg: 11.5,
      heightCm: 120,
      language: 'te',
      inputMode: 'sample_clip',
      rawTranscript: 'Demo Ananya 3 years 11.5 kg 120 cm',
      confirmationMethod: 'voice',
      confirmationKeyword: 'Avunu',
      confirmedAt: TS_1,
      screeningFlag: PRE_M7_SCREENING_FLAG,
      screeningLabel: PRE_M7_SCREENING_LABEL,
      syncStatus: 'sync_failed',
      retryCount: 1,
      lastSyncError: 'Rejected earlier by server',
      lastSyncFailureCode: 'VALIDATION_ERROR',
      syncRetryable: false,
      createdAt: TS_1,
      updatedAt: TS_1,
      syncedAt: null,
      isDemoData: true
    };
    await db.records.put(failedPreM7Record);

    let corr = entryPipelineReducer(createInitialWorkflowState(ID_2, 'en'), {
      type: 'START_CORRECTION',
      record: failedPreM7Record
    });
    expect(corr.demoReviewRequested).toBe(false);
    expect(corr.correctionTarget?.hasFieldEdits).toBe(false);

    // Flipping Mark for Demo Review WITHOUT changing any normalized field/transcript must NOT allow staging
    corr = entryPipelineReducer(corr, {
      type: 'SET_DEMO_REVIEW_REQUESTED',
      demoReviewRequested: true
    });
    expect(corr.demoReviewRequested).toBe(true);
    expect(corr.correctionTarget?.hasFieldEdits).toBe(false);

    const blockedStage = entryPipelineReducer(corr, { type: 'VALIDATE_AND_STAGE_REVIEW' });
    expect(blockedStage.status).toBe('needs_review');
    expect(blockedStage.validatedDraft).toBeNull();
    expect(blockedStage.rejectionNote).toMatch(/No normalized field or transcript changes/i);

    // Adding an actual normalized growth field change unlocks staging and saves demo_review
    corr = entryPipelineReducer(corr, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '12.1'
    });
    corr = entryPipelineReducer(corr, { type: 'VALIDATE_AND_STAGE_REVIEW' });
    expect(corr.status).toBe('draft_validated_unconfirmed');
    expect(corr.demoScreening?.screeningFlag).toBe('demo_review');

    corr = entryPipelineReducer(corr, { type: 'START_READBACK', readbackText: 'Summary' });
    corr = entryPipelineReducer(corr, {
      type: 'COMPLETE_READBACK',
      outcome: 'skipped',
      reason: 'Skipped',
      voiceLangUsed: null
    });
    corr = entryPipelineReducer(corr, {
      type: 'CONFIRM_DRAFT',
      method: 'button',
      keyword: null,
      confirmedAt: TS_2
    });
    corr = entryPipelineReducer(corr, { type: 'START_SAVE' });

    const saved = await saveCorrectedRecord(db, corr.pendingRecord!, {
      id: ID_1,
      createdAt: TS_1,
      updatedAt: TS_1
    });
    expect(saved.id).toBe(ID_1);
    expect(saved.createdAt).toBe(TS_1);
    expect(saved.screeningFlag).toBe('demo_review');
    expect(saved.screeningLabel).toBe(DEMO_REVIEW_SCREENING_LABEL);
    expect(saved.syncStatus).toBe('pending_sync');
  });

  it('5. never blocks local saving or Express sync for demo_review alerts and keeps legacy unscreened records valid', async () => {
    const sharedFactory = new IDBFactory();
    const db1 = makeFakeDb(sharedFactory);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'karyaloop-m7-e2e-'));
    tempDirs.push(tmpDir);
    const store = createJsonRecordStore({
      dataFilePath: path.join(tmpDir, 'm7-records.json')
    });
    const app = createApp({ store, isProdStatic: false });
    const server = http.createServer(app);
    openServers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // Legacy 2-arg M5/M6 record ('unscreened') + M7 default ('demo_ok') + M7 alert ('demo_review')
    const legacyDraft = advanceAndSaveInReducer(ID_1, false, TS_1).validatedDraft!;
    const legacyBuilt = buildGrowthRecord(legacyDraft, {
      confirmationMethod: 'button',
      confirmationKeyword: null,
      confirmedAt: TS_1
    });
    expect(legacyBuilt.ok).toBe(true);
    if (!legacyBuilt.ok) return;
    expect(legacyBuilt.value.screeningFlag).toBe('unscreened');

    const okRecord = advanceAndSaveInReducer(ID_2, false, TS_2).pendingRecord!;
    expect(okRecord.screeningFlag).toBe('demo_ok');
    expect(okRecord.screeningLabel).toBe(DEMO_OK_SCREENING_LABEL);

    const reviewRecord = advanceAndSaveInReducer(ID_3, true, TS_3).pendingRecord!;
    expect(reviewRecord.screeningFlag).toBe('demo_review');
    expect(reviewRecord.screeningLabel).toBe(DEMO_REVIEW_SCREENING_LABEL);

    await saveConfirmedRecord(db1, legacyBuilt.value);
    await saveConfirmedRecord(db1, okRecord);
    await saveConfirmedRecord(db1, reviewRecord);
    db1.close();

    // Reopen fresh Dexie instance and verify offline reload + live Express sync across all 3 screening states
    const db2 = makeFakeDb(sharedFactory);
    const reloaded = await listLocalGrowthRecords(db2);
    expect(reloaded.map((r) => [r.id, r.screeningFlag])).toEqual([
      [ID_3, 'demo_review'],
      [ID_2, 'demo_ok'],
      [ID_1, 'unscreened']
    ]);

    const syncRes = await syncPendingRecords({
      db: db2,
      endpoint: `${baseUrl}/api/sync`,
      navigatorLocks: grantedWebLocks
    });
    expect(syncRes).toMatchObject({
      executed: true,
      attemptedCount: 3,
      syncedCount: 3,
      failedCount: 0
    });

    const apiListRes = await fetch(`${baseUrl}/api/records`);
    expect(apiListRes.status).toBe(200);
    const apiList = (await apiListRes.json()) as {
      count: number;
      records: Array<{ id: string; screeningFlag: string; screeningLabel: string }>;
    };
    expect(apiList.count).toBe(3);
    expect(apiList.records.map((r) => [r.id, r.screeningFlag])).toEqual([
      [ID_3, 'demo_review'],
      [ID_2, 'demo_ok'],
      [ID_1, 'unscreened']
    ]);

    // Verify canonical STALE_RECORD vs duplicate distinguishes screeningFlag/screeningLabel changes
    const staleRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        batchId: ID_4,
        clientTimestamp: TS_3,
        records: [
          {
            ...reviewRecord,
            screeningFlag: 'demo_ok',
            screeningLabel: DEMO_OK_SCREENING_LABEL,
            syncStatus: undefined,
            retryCount: undefined,
            lastSyncError: undefined,
            lastSyncFailureCode: undefined,
            syncRetryable: undefined,
            syncedAt: undefined
          }
        ]
      })
    });
    const staleBody = (await staleRes.json()) as {
      failed: Array<{ code: string; retryable: boolean }>;
    };
    expect(staleBody.failed[0]).toMatchObject({
      code: 'STALE_RECORD',
      retryable: false
    });
  });
});
