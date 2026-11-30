import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import {
  createInitialWorkflowState,
  entryPipelineReducer,
  runWithExclusiveLock
} from '../src/state/entryPipeline';
import { createKaryaLoopDb, KARYALOOP_DB_NAME } from '../src/storage/db';
import {
  buildGrowthRecord,
  formatStorageError,
  listLocalGrowthRecords,
  PRE_M7_SCREENING_FLAG,
  PRE_M7_SCREENING_LABEL,
  saveConfirmedRecord,
  validateConfirmationMetadata,
  validatePrePersistRecord
} from '../src/storage/growthStorage';
import type {
  ConfirmationMethod,
  DraftConfirmationDetails,
  GrowthRecord,
  ValidatedGrowthDraft
} from '../src/types/growth';
import {
  createDraftId,
  isValidUuidV4,
  parseStrictUtcMs
} from '../src/utils/growthValidation';

const DRAFT_1 = '11111111-1111-4111-8111-111111111111';
const DRAFT_2 = '22222222-2222-4222-8222-222222222222';
const DRAFT_3 = '33333333-3333-4333-8333-333333333333';
const TS_1 = '2026-11-29T06:00:00.000Z';
const TS_2 = '2026-11-29T06:05:00.000Z';

function makeConfirmedDraft(overrides: Partial<ValidatedGrowthDraft> = {}): ValidatedGrowthDraft {
  return {
    id: DRAFT_1,
    childName: 'Demo Ananya',
    ageMonths: 36,
    ageInputValue: 3,
    ageInputUnit: 'years',
    weightKg: 11.5,
    heightCm: 120,
    language: 'te',
    inputMode: 'sample_clip',
    rawTranscript:
      'Demo Ananya, vayasu moodu samvatsaralu, baruvu padakondunnara kilo, etthu noota iravai cm',
    isDemoData: true,
    confirmed: true,
    saved: false,
    ...overrides
  };
}

function advanceToAwaitingConfirmation(draftId = DRAFT_1, language: 'en' | 'te' | 'hi' = 'te') {
  let state = createInitialWorkflowState(draftId, language);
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
  state = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });
  state = entryPipelineReducer(state, { type: 'START_READBACK', readbackText: 'Summary' });
  state = entryPipelineReducer(state, {
    type: 'COMPLETE_READBACK',
    outcome: 'completed',
    reason: null,
    voiceLangUsed: 'te-IN'
  });
  return state;
}

function createFakeDb(factory = new IDBFactory(), name = KARYALOOP_DB_NAME) {
  return createKaryaLoopDb(name, { indexedDB: factory, IDBKeyRange });
}

describe('M5 Shared UTC & UUID Validators', () => {
  it('1. validates strict calendar UTC Z timestamps and UUID v4 strings per SPEC.md 5.3B', () => {
    expect(isValidUuidV4(DRAFT_1)).toBe(true);
    expect(isValidUuidV4(createDraftId())).toBe(true);
    expect(isValidUuidV4('not-a-uuid')).toBe(false);
    expect(isValidUuidV4('11111111-1111-1111-8111-111111111111')).toBe(false); // version 1 != 4

    expect(parseStrictUtcMs('2026-11-29T06:00:00Z')).not.toBeNull();
    expect(parseStrictUtcMs('2026-11-29T06:00:00.1Z')).toBe(
      parseStrictUtcMs('2026-11-29T06:00:00.100Z')
    );
    expect(parseStrictUtcMs('2026-11-29T06:00:00.01Z')).toBe(
      parseStrictUtcMs('2026-11-29T06:00:00.010Z')
    );
    expect(parseStrictUtcMs('2026-11-29T06:00:00.1234Z')).toBeNull();
    expect(parseStrictUtcMs('2026-02-29T00:00:00Z')).toBeNull();
    expect(parseStrictUtcMs('0000-01-01T00:00:00Z')).toBeNull();
    expect(parseStrictUtcMs('2026-11-29T06:00:00+05:30')).toBeNull();
  });
});

describe('M5 Method-Specific Confirmation Metadata & Pre-Persist Validation', () => {
  it('2. validates voice and button confirmation metadata method-specifically', async () => {
    const db = createFakeDb();

    // Positive voice keywords across en, te, hi
    for (const [idx, kw] of ['Yes', 'Avunu', 'అవును', 'Haan', 'जी हाँ'].entries()) {
      const id = `11111111-1111-4111-8111-11111111111${idx}`;
      const built = buildGrowthRecord(makeConfirmedDraft({ id }), {
        confirmationMethod: 'voice',
        confirmationKeyword: kw,
        confirmedAt: TS_1
      });
      expect(built.ok).toBe(true);
      if (built.ok) {
        await saveConfirmedRecord(db, built.value);
      }
    }
    expect(await db.records.count()).toBe(5);

    // Negative voice cases write 0 rows
    const badVoiceKeywords: Array<string | null> = [
      null,
      '',
      '   ',
      'No',
      'Kaadu',
      'Nahi',
      'yes no',
      'maybe confirm',
      'X'.repeat(65)
    ];
    for (const badKw of badVoiceKeywords) {
      const res = validateConfirmationMetadata('voice', badKw, TS_1);
      expect(res.ok).toBe(false);
    }

    // Positive button case allows confirmationKeyword === null
    const buttonBuilt = buildGrowthRecord(makeConfirmedDraft({ id: DRAFT_2 }), {
      confirmationMethod: 'button',
      confirmationKeyword: null,
      confirmedAt: TS_1
    });
    expect(buttonBuilt.ok).toBe(true);
    if (buttonBuilt.ok) {
      await saveConfirmedRecord(db, buttonBuilt.value);
      expect(buttonBuilt.value.confirmationKeyword).toBeNull();
    }

    // Negative button cases (unexpected string keyword, bad method, bad timestamp)
    expect(validateConfirmationMetadata('button', 'Yes', TS_1).ok).toBe(false);
    expect(validateConfirmationMetadata('button', '', TS_1).ok).toBe(false);
    expect(validateConfirmationMetadata('auto' as ConfirmationMethod, null, TS_1).ok).toBe(false);
    expect(validateConfirmationMetadata('button', null, '2026-02-29T00:00:00Z').ok).toBe(false);
    expect(validateConfirmationMetadata('button', null, '2026-11-29T06:00:00+05:30').ok).toBe(
      false
    );

    db.close();
  });

  it('3. rejects unconfirmed drafts, non-demo payloads, and invalid fields before opening IndexedDB writes', async () => {
    const db = createFakeDb();

    // Unconfirmed draft rejected cleanly
    const unconfirmed = buildGrowthRecord(
      makeConfirmedDraft({ confirmed: false }),
      { confirmationMethod: 'button', confirmationKeyword: null, confirmedAt: TS_1 }
    );
    expect(unconfirmed.ok).toBe(false);

    const valid = buildGrowthRecord(makeConfirmedDraft(), {
      confirmationMethod: 'voice',
      confirmationKeyword: 'Avunu',
      confirmedAt: TS_1
    });
    expect(valid.ok).toBe(true);
    if (!valid.ok) {
      return;
    }

    const badPayloads: unknown[] = [
      { ...valid.value, confirmationKeyword: null }, // voice missing keyword
      { ...valid.value, confirmationMethod: 'button', confirmationKeyword: 'Avunu' },
      { ...valid.value, confirmedAt: 'invalid-ts' },
      { ...valid.value, isDemoData: false },
      { ...valid.value, id: 'bad-id' },
      { ...valid.value, childName: '' },
      { ...valid.value, weightKg: 101 },
      { ...valid.value, heightCm: 0 },
      { ...valid.value, ageMonths: 12 }, // mismatch with 3 years
      { ...valid.value, syncStatus: 'synced' }
    ];

    for (const payload of badPayloads) {
      expect(validatePrePersistRecord(payload).ok).toBe(false);
      await expect(saveConfirmedRecord(db, payload as GrowthRecord)).rejects.toThrow();
    }

    expect(await db.records.count()).toBe(0);
    db.close();
  });
});

describe('M5 Dexie Schema, Reload Persistence & Lifecycle Immutability', () => {
  it('4. persists pending_sync records across KaryaLoopDB close/reopen (reload simulation)', async () => {
    const sharedFactory = new IDBFactory();
    const db1 = createFakeDb(sharedFactory);

    const rec1 = buildGrowthRecord(
      makeConfirmedDraft({ id: DRAFT_1, childName: 'Demo Ananya' }),
      { confirmationMethod: 'voice', confirmationKeyword: 'అవును', confirmedAt: TS_1 }
    );
    const rec2 = buildGrowthRecord(
      makeConfirmedDraft({
        id: DRAFT_2,
        childName: 'Demo Aarav',
        language: 'en',
        inputMode: 'typed'
      }),
      { confirmationMethod: 'button', confirmationKeyword: null, confirmedAt: TS_2 }
    );
    expect(rec1.ok && rec2.ok).toBe(true);
    if (!rec1.ok || !rec2.ok) {
      return;
    }

    await saveConfirmedRecord(db1, rec1.value);
    await saveConfirmedRecord(db1, rec2.value);

    const indexedColumns = db1.records.schema.indexes.map((i) => i.name);
    expect(indexedColumns).toEqual(
      expect.arrayContaining([
        'syncStatus',
        'syncRetryable',
        'screeningFlag',
        'language',
        'createdAt',
        'updatedAt',
        'childName'
      ])
    );
    db1.close();

    // Simulate page reload / browser restart by opening a fresh KaryaLoopDB instance
    const db2 = createFakeDb(sharedFactory);
    const reloaded = await listLocalGrowthRecords(db2);
    expect(reloaded).toHaveLength(2);
    expect(reloaded[0].id).toBe(DRAFT_2);
    expect(reloaded[0].confirmationMethod).toBe('button');
    expect(reloaded[0].confirmationKeyword).toBeNull();
    expect(reloaded[1].id).toBe(DRAFT_1);
    expect(reloaded[1].confirmationMethod).toBe('voice');
    expect(reloaded[1].confirmationKeyword).toBe('అవును');
    expect(reloaded[1].syncStatus).toBe('pending_sync');
    expect(reloaded[1].screeningFlag).toBe(PRE_M7_SCREENING_FLAG);
    expect(reloaded[1].screeningLabel).toBe(PRE_M7_SCREENING_LABEL);
    expect(reloaded[1].isDemoData).toBe(true);
    db2.close();
  });

  it('5. enforces awaiting_confirmation -> confirmed_unsaved -> saving -> saved_local and blocks unconfirmed START_SAVE', () => {
    // Unconfirmed states must never enter saving
    const idle = createInitialWorkflowState(DRAFT_1);
    expect(entryPipelineReducer(idle, { type: 'START_SAVE' }).status).toBe('idle');

    let review = createInitialWorkflowState(DRAFT_1);
    review = entryPipelineReducer(review, {
      type: 'UPDATE_FIELD',
      field: 'childName',
      value: 'Demo Priya'
    });
    expect(entryPipelineReducer(review, { type: 'START_SAVE' }).status).toBe('needs_review');

    const awaiting = advanceToAwaitingConfirmation(DRAFT_1, 'te');
    // Cannot call START_SAVE directly before CONFIRM_DRAFT transitions to confirmed_unsaved
    expect(entryPipelineReducer(awaiting, { type: 'START_SAVE' }).status).toBe(
      'awaiting_confirmation'
    );

    const confirmedUnsaved = entryPipelineReducer(awaiting, {
      type: 'CONFIRM_DRAFT',
      method: 'voice',
      keyword: 'Avunu',
      confirmedAt: TS_1
    });
    expect(confirmedUnsaved.status).toBe('confirmed_unsaved');
    expect(confirmedUnsaved.validatedDraft?.confirmed).toBe(true);

    const saving = entryPipelineReducer(confirmedUnsaved, { type: 'START_SAVE' });
    expect(saving.status).toBe('saving');
    expect(saving.pendingRecord?.confirmedAt).toBe(TS_1);
    expect(saving.pendingRecord?.confirmationMethod).toBe('voice');
    expect(saving.pendingRecord?.confirmationKeyword).toBe('Avunu');

    // Duplicate START_SAVE during saving is ignored
    expect(entryPipelineReducer(saving, { type: 'START_SAVE' })).toBe(saving);

    const saved = entryPipelineReducer(saving, {
      type: 'SAVE_SUCCEEDED',
      savedRecord: saving.pendingRecord!,
      nextDraftId: DRAFT_3
    });
    expect(saved.status).toBe('saved_local');
    expect(saved.draftId).toBe(DRAFT_3);
    expect(saved.lastSavedRecord?.id).toBe(DRAFT_1);
    expect(saved.validatedDraft).toBeNull();
    expect(saved.confirmation).toBeNull();
    expect(saved.pendingRecord).toBeNull();
  });

  it('6. enforces strict saved_local immutability until CLEAR_DRAFT starts a fresh draft', () => {
    let state = advanceToAwaitingConfirmation(DRAFT_1, 'en');
    state = entryPipelineReducer(state, {
      type: 'CONFIRM_DRAFT',
      method: 'button',
      keyword: null,
      confirmedAt: TS_1
    });
    state = entryPipelineReducer(state, { type: 'START_SAVE' });
    const savedState = entryPipelineReducer(state, {
      type: 'SAVE_SUCCEEDED',
      savedRecord: state.pendingRecord!,
      nextDraftId: DRAFT_2
    });
    expect(savedState.status).toBe('saved_local');

    // Every edit, parse, confirmation, and save action must be a strict no-op on saved_local
    const blockedActions = [
      { type: 'UPDATE_FIELD', field: 'childName', value: 'Tampered Name' },
      { type: 'UPDATE_AGE_UNIT', ageInputUnit: 'months' },
      { type: 'UPDATE_TRANSCRIPT', rawTranscript: 'Tampered transcript' },
      { type: 'SUBMIT_TYPED_TRANSCRIPT' },
      { type: 'EXTRACT_TRANSCRIPT' },
      { type: 'APPLY_VOICE_TRANSCRIPT', spokenTranscript: 'Demo Ravi 2 years 11 kg 85 cm' },
      { type: 'APPLY_SAMPLE_CLIP', transcript: 'Demo Aarav, 2 years, 12.5 kg, 88 cm', language: 'en' },
      { type: 'SET_LANGUAGE', language: 'hi' },
      { type: 'VALIDATE_AND_STAGE_REVIEW' },
      { type: 'START_READBACK', readbackText: 'Tampered' },
      { type: 'CONFIRM_DRAFT', method: 'button', keyword: null, confirmedAt: TS_2 },
      { type: 'START_SAVE' },
      { type: 'RETRY_SAVE' },
      { type: 'REJECT_CONFIRMATION', keyword: 'No' },
      { type: 'EDIT_SAVE_ERROR_DRAFT' }
    ] as const;

    for (const action of blockedActions) {
      expect(entryPipelineReducer(savedState, action)).toBe(savedState);
    }

    // Explicit Start New Draft (CLEAR_DRAFT) opens a clean draft cleanly
    const freshDraft = entryPipelineReducer(savedState, {
      type: 'CLEAR_DRAFT',
      draftId: DRAFT_3
    });
    expect(freshDraft.status).toBe('idle');
    expect(freshDraft.draftId).toBe(DRAFT_3);
    expect(freshDraft.lastSavedRecord).toBeNull();
    expect(freshDraft.formValues.childName).toBe('');
  });

  it('7. prevents duplicate IndexedDB rows via synchronous lock and idempotent put()', async () => {
    const db = createFakeDb();
    const lockRef = { current: false };
    const details: DraftConfirmationDetails = {
      confirmationMethod: 'voice',
      confirmationKeyword: 'Haan',
      confirmedAt: TS_1
    };
    const built = buildGrowthRecord(makeConfirmedDraft({ id: DRAFT_1, language: 'hi' }), details);
    expect(built.ok).toBe(true);
    if (!built.ok) {
      return;
    }

    let putCalls = 0;
    const origPut = db.records.put.bind(db.records);
    let releasePut!: () => void;
    vi.spyOn(db.records, 'put').mockImplementation((rec) => {
      putCalls += 1;
      return new Promise<string>((resolve) => {
        releasePut = () => {
          void origPut(rec).then(resolve);
        };
      }) as unknown as ReturnType<typeof origPut>;
    });

    const first = runWithExclusiveLock(lockRef, () => saveConfirmedRecord(db, built.value));
    expect(lockRef.current).toBe(true);

    // Concurrent second tap on same tick is blocked immediately
    const duplicate = await runWithExclusiveLock(lockRef, () =>
      saveConfirmedRecord(db, built.value)
    );
    expect(duplicate).toEqual({ executed: false });
    expect(putCalls).toBe(1);

    releasePut();
    await first;
    expect(lockRef.current).toBe(false);

    // Even direct idempotent retry put with same id never creates a second row
    await origPut(built.value);
    expect(await db.records.count()).toBe(1);
    db.close();
  });

  it('8. handles save_error honestly, preserves timestamps/provenance across Retry Save, and clears confirmation on edit', async () => {
    const db = createFakeDb();
    const quotaErr = Object.assign(new Error('Storage quota full'), {
      name: 'QuotaExceededError'
    });
    const putSpy = vi.spyOn(db.records, 'put').mockRejectedValueOnce(quotaErr);

    let state = advanceToAwaitingConfirmation(DRAFT_1, 'te');
    state = entryPipelineReducer(state, {
      type: 'CONFIRM_DRAFT',
      method: 'voice',
      keyword: 'అవును',
      confirmedAt: TS_1
    });
    state = entryPipelineReducer(state, { type: 'START_SAVE' });
    expect(state.status).toBe('saving');

    const firstRecord = state.pendingRecord!;
    await expect(saveConfirmedRecord(db, firstRecord)).rejects.toThrow(/quota exceeded/i);
    expect(await db.records.count()).toBe(0);

    state = entryPipelineReducer(state, {
      type: 'SAVE_FAILED',
      error: formatStorageError(quotaErr)
    });
    expect(state.status).toBe('save_error');
    expect(state.draftId).toBe(DRAFT_1);
    expect(state.confirmation).toEqual({
      confirmationMethod: 'voice',
      confirmationKeyword: 'అవును',
      confirmedAt: TS_1
    });

    // Restore IndexedDB write and retry WITHOUT editing -> preserves exact timestamps and provenance
    putSpy.mockRestore();
    state = entryPipelineReducer(state, { type: 'RETRY_SAVE' });
    expect(state.status).toBe('saving');
    expect(state.pendingRecord).toBe(firstRecord);
    expect(state.pendingRecord?.confirmedAt).toBe(TS_1);
    expect(state.pendingRecord?.createdAt).toBe(TS_1);
    expect(state.pendingRecord?.updatedAt).toBe(TS_1);
    expect(state.pendingRecord?.confirmationMethod).toBe('voice');
    expect(state.pendingRecord?.confirmationKeyword).toBe('అవును');

    const persisted = await saveConfirmedRecord(db, state.pendingRecord!);
    state = entryPipelineReducer(state, {
      type: 'SAVE_SUCCEEDED',
      savedRecord: persisted,
      nextDraftId: DRAFT_2
    });
    expect(state.status).toBe('saved_local');
    expect(await db.records.count()).toBe(1);

    // Branch B: editing an unsaved save_error draft invalidates previous confirmation
    let failedState = advanceToAwaitingConfirmation(DRAFT_3, 'en');
    failedState = entryPipelineReducer(failedState, {
      type: 'CONFIRM_DRAFT',
      method: 'button',
      keyword: null,
      confirmedAt: TS_1
    });
    failedState = entryPipelineReducer(failedState, { type: 'START_SAVE' });
    failedState = entryPipelineReducer(failedState, {
      type: 'SAVE_FAILED',
      error: 'Blocked storage'
    });
    expect(failedState.status).toBe('save_error');

    const editedAfterFailure = entryPipelineReducer(failedState, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '11.8'
    });
    expect(editedAfterFailure.status).toBe('needs_review');
    expect(editedAfterFailure.draftId).toBe(DRAFT_3);
    expect(editedAfterFailure.confirmation).toBeNull();
    expect(editedAfterFailure.validatedDraft).toBeNull();
    expect(editedAfterFailure.pendingRecord).toBeNull();
    expect(editedAfterFailure.saveError).toBeNull();
    expect(editedAfterFailure.priorReviewCleared).toBe(true);

    // Explicit EDIT_SAVE_ERROR_DRAFT button also invalidates confirmation cleanly
    const clickedEdit = entryPipelineReducer(failedState, {
      type: 'EDIT_SAVE_ERROR_DRAFT'
    });
    expect(clickedEdit.status).toBe('needs_review');
    expect(clickedEdit.confirmation).toBeNull();
    expect(clickedEdit.pendingRecord).toBeNull();

    db.close();
  });
});
