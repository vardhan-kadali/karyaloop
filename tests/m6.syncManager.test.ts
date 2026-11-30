import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKaryaLoopDb, KARYALOOP_DB_NAME, type KaryaLoopDB } from '../src/storage/db';
import { PRE_M7_SCREENING_FLAG, PRE_M7_SCREENING_LABEL } from '../src/storage/growthStorage';
import {
  computeQueueSyncCounts,
  extractServerUpdatedAtFromError,
  isRecordEligibleForSync,
  recoverInterruptedSyncingRecords,
  SYNC_ENDPOINT,
  SYNC_REQUEST_TIMEOUT_MS,
  SYNC_WEB_LOCK_NAME,
  syncPendingRecords,
  type WebLockManagerLike
} from '../src/storage/syncManager';
import type { GrowthRecord, SyncBatchRequest } from '../src/types/growth';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';
const ID_4 = '44444444-4444-4444-8444-444444444444';
const ID_5 = '55555555-5555-4555-8555-555555555555';
const ID_6 = '66666666-6666-4666-8666-666666666666';

const TS_1 = '2026-11-29T06:00:00.000Z';
const TS_2 = '2026-11-29T07:00:00.000Z';
const TS_SERVER = '2026-11-29T08:00:00.000Z';

const openedDbs: KaryaLoopDB[] = [];

function makeDb(): KaryaLoopDB {
  const db = createKaryaLoopDb(KARYALOOP_DB_NAME, {
    indexedDB: new IDBFactory(),
    IDBKeyRange
  });
  openedDbs.push(db);
  return db;
}

function makeUuidV4FromIndex(n: number): string {
  const tail = n.toString(16).padStart(12, '0');
  return `aaaaaaaa-aaaa-4aaa-8aaa-${tail}`;
}

function makeGrowthRecord(overrides: Partial<GrowthRecord> = {}): GrowthRecord {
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
    rawTranscript: 'Demo Ananya age 2 years weight 11.5 kg height 86.2 cm',
    confirmationMethod: 'voice',
    confirmationKeyword: 'Avunu',
    confirmedAt: TS_1,
    screeningFlag: PRE_M7_SCREENING_FLAG,
    screeningLabel: PRE_M7_SCREENING_LABEL,
    syncStatus: 'pending_sync',
    retryCount: 0,
    lastSyncError: null,
    lastSyncFailureCode: null,
    syncRetryable: true,
    createdAt: TS_1,
    updatedAt: TS_1,
    syncedAt: null,
    isDemoData: true,
    ...overrides
  };
}

function makeWebLocks(granted = true): {
  locks: WebLockManagerLike;
  calls: Array<{ name: string; ifAvailable?: boolean }>;
} {
  const calls: Array<{ name: string; ifAvailable?: boolean }> = [];
  return {
    calls,
    locks: {
      request: async (name, options, callback) => {
        calls.push({ name, ifAvailable: options.ifAvailable });
        return callback(granted ? { name, mode: options.mode ?? 'exclusive' } : null);
      }
    }
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (openedDbs.length > 0) {
    const db = openedDbs.pop()!;
    db.close();
  }
});

describe('M6 Client Sync Manager — Queue Counts, Batching & Pre-Flight Quarantine', () => {
  it('1. computes accurate queue counts, eligibility filters, and extracts serverUpdatedAt', () => {
    const records: GrowthRecord[] = [
      makeGrowthRecord({ id: ID_1, syncStatus: 'pending_sync', syncRetryable: true }),
      makeGrowthRecord({ id: ID_2, syncStatus: 'syncing' }),
      makeGrowthRecord({ id: ID_3, syncStatus: 'synced', syncedAt: TS_2 }),
      makeGrowthRecord({
        id: ID_4,
        syncStatus: 'sync_failed',
        syncRetryable: true,
        lastSyncFailureCode: 'INTERNAL_ERROR'
      }),
      makeGrowthRecord({
        id: ID_5,
        syncStatus: 'sync_failed',
        syncRetryable: false,
        lastSyncFailureCode: 'STALE_RECORD',
        lastSyncError: `Older record (serverUpdatedAt: ${TS_SERVER})`
      })
    ];

    expect(computeQueueSyncCounts(records)).toEqual({
      total: 5,
      pendingSync: 1,
      syncing: 1,
      synced: 1,
      syncFailed: 2,
      retryableFailed: 1,
      nonRetryableFailed: 1
    });

    expect(isRecordEligibleForSync(records[0])).toBe(true);
    expect(isRecordEligibleForSync(records[0], new Set([ID_1.toLowerCase()]))).toBe(false);
    expect(isRecordEligibleForSync(records[1])).toBe(false);
    expect(isRecordEligibleForSync(records[2])).toBe(false);
    expect(isRecordEligibleForSync(records[3])).toBe(true);
    expect(isRecordEligibleForSync(records[4])).toBe(false);

    expect(extractServerUpdatedAtFromError(records[4].lastSyncError)).toBe(Date.parse(TS_SERVER));
    expect(extractServerUpdatedAtFromError('Plain error without timestamp')).toBeNull();
    expect(extractServerUpdatedAtFromError(null)).toBeNull();
  });

  it('2. chunks up to 100 eligible records chronologically and reconciles 205 records across 3 batches', async () => {
    const db = makeDb();
    const baseMs = Date.parse('2026-11-29T00:00:00.000Z');
    const seeded: GrowthRecord[] = [];

    for (let i = 0; i < 205; i += 1) {
      const ts = new Date(baseMs + i * 1000).toISOString();
      seeded.push(
        makeGrowthRecord({
          id: makeUuidV4FromIndex(205 - i),
          childName: `Demo Child ${i}`,
          createdAt: ts,
          confirmedAt: ts,
          updatedAt: ts,
          syncStatus: i % 5 === 0 ? 'sync_failed' : 'pending_sync',
          syncRetryable: true,
          retryCount: i % 5 === 0 ? 1 : 0
        })
      );
    }
    // Non-eligible rows that must not be sent
    seeded.push(makeGrowthRecord({ id: ID_1, syncStatus: 'synced', syncedAt: TS_1 }));
    seeded.push(
      makeGrowthRecord({
        id: ID_2,
        syncStatus: 'sync_failed',
        syncRetryable: false,
        lastSyncFailureCode: 'VALIDATION_ERROR'
      })
    );

    await db.records.bulkPut(seeded);

    const chunkSizes: number[] = [];
    const seenIdsInOrder: string[] = [];
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as SyncBatchRequest;
      chunkSizes.push(body.records.length);
      for (const r of body.records) {
        seenIdsInOrder.push(r.id);
      }
      return jsonResponse(200, {
        batchId: body.batchId,
        serverTimestamp: TS_SERVER,
        synced: body.records.map((r) => ({ id: r.id, status: 'created' })),
        failed: []
      });
    });

    const summary = await syncPendingRecords({
      db,
      fetchImpl: fetchMock,
      navigatorLocks: makeWebLocks(true).locks
    });

    expect(chunkSizes).toEqual([100, 100, 5]);
    expect(seenIdsInOrder[0]).toBe(makeUuidV4FromIndex(205));
    expect(seenIdsInOrder[204]).toBe(makeUuidV4FromIndex(1));
    expect(summary).toMatchObject({
      executed: true,
      attemptedCount: 205,
      syncedCount: 205,
      failedCount: 0,
      nonRetryableFailedCount: 0,
      retryableFailedCount: 0,
      errorMessage: null
    });

    const untouchedNonRetryable = await db.records.get(ID_2);
    expect(untouchedNonRetryable?.syncStatus).toBe('sync_failed');
    expect(untouchedNonRetryable?.syncRetryable).toBe(false);
  });

  it('3. quarantines invalid client records before HTTP send while re-checking live row state inside transaction', async () => {
    const db = makeDb();
    const invalidRow = makeGrowthRecord({
      id: ID_1,
      weightKg: -2, // violates schema
      createdAt: TS_1,
      updatedAt: TS_1
    });
    const validRow = makeGrowthRecord({
      id: ID_2,
      childName: 'Demo Valid',
      createdAt: TS_2,
      confirmedAt: TS_2,
      updatedAt: TS_2
    });
    const skippedUpdatedRow = makeGrowthRecord({
      id: ID_3,
      weightKg: -3,
      createdAt: TS_1,
      updatedAt: TS_1
    });
    await db.records.bulkPut([invalidRow, validRow, skippedUpdatedRow]);

    // Simulate concurrent live correction making skippedUpdatedRow valid during quarantine check
    const origGet = db.records.get.bind(db.records);
    let interceptedSkippedRow = false;
    vi.spyOn(db.records, 'get').mockImplementation(((key: string) => {
      if (key === ID_3 && !interceptedSkippedRow) {
        interceptedSkippedRow = true;
        return origGet(key).then((live) =>
          live
            ? {
                ...live,
                weightKg: 12.3,
                updatedAt: TS_SERVER
              }
            : live
        );
      }
      return origGet(key);
    }) as unknown as typeof db.records.get);

    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as SyncBatchRequest;
      expect(body.records.map((r) => r.id)).toEqual([ID_2]);
      return jsonResponse(200, {
        batchId: body.batchId,
        serverTimestamp: TS_SERVER,
        synced: [{ id: ID_2, status: 'created' }],
        failed: []
      });
    });

    const summary = await syncPendingRecords({
      db,
      fetchImpl: fetchMock,
      navigatorLocks: makeWebLocks(true).locks
    });

    expect(summary.executed).toBe(true);
    expect(summary.syncedCount).toBe(1);
    expect(summary.nonRetryableFailedCount).toBe(1);

    const q1 = await db.records.get(ID_1);
    expect(q1).toMatchObject({
      syncStatus: 'sync_failed',
      syncRetryable: false,
      lastSyncFailureCode: 'VALIDATION_ERROR'
    });

    const s2 = await db.records.get(ID_2);
    expect(s2?.syncStatus).toBe('synced');

    // Concurrent live row whose updatedAt/validity changed inside tx was NOT wrongly quarantined
    const k3 = await db.records.get(ID_3);
    expect(k3?.syncStatus).toBe('pending_sync');
    expect(k3?.updatedAt).toBe(TS_1);
  });
});

describe('M6 Client Sync Manager — Reconciliation, Validation & Failures', () => {
  it('4. reconciles partial 200 outcomes, enforces monotonic guards, and restores omitted records cleanly', async () => {
    const db = makeDb();
    await db.records.bulkPut([
      makeGrowthRecord({ id: ID_1, createdAt: '2026-11-29T01:00:00.000Z', updatedAt: TS_1 }),
      makeGrowthRecord({ id: ID_2, createdAt: '2026-11-29T02:00:00.000Z', updatedAt: TS_1 }),
      makeGrowthRecord({ id: ID_3, createdAt: '2026-11-29T03:00:00.000Z', updatedAt: TS_1 }),
      makeGrowthRecord({ id: ID_4, createdAt: '2026-11-29T04:00:00.000Z', updatedAt: TS_1 }),
      makeGrowthRecord({ id: ID_5, createdAt: '2026-11-29T05:00:00.000Z', updatedAt: TS_1 }),
      makeGrowthRecord({ id: ID_6, createdAt: '2026-11-29T06:00:00.000Z', updatedAt: TS_1 })
    ]);

    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as SyncBatchRequest;
      // Simulate mid-flight local correction advancing ID_5 updatedAt & external sync marking ID_6 synced
      await db.records.update(ID_5, { updatedAt: TS_SERVER, syncStatus: 'pending_sync' });
      await db.records.update(ID_6, { syncStatus: 'synced', syncedAt: TS_2 });

      return jsonResponse(200, {
        batchId: body.batchId,
        serverTimestamp: TS_SERVER,
        synced: [
          { id: ID_1, status: 'created' },
          { id: ID_5, status: 'updated' },
          { id: ID_6, status: 'duplicate' }
        ],
        failed: [
          {
            recordIndex: 1,
            id: ID_2,
            code: 'STALE_RECORD',
            retryable: false,
            message: 'Older updatedAt rejected.',
            serverUpdatedAt: TS_SERVER
          },
          {
            recordIndex: 2,
            id: ID_3,
            code: 'INTERNAL_ERROR',
            retryable: true,
            message: 'Temporary error.'
          }
        ]
        // Notice ID_4 (recordIndex 3) omitted from both synced and failed -> restore cleanly
      });
    });

    const summary = await syncPendingRecords({
      db,
      fetchImpl: fetchMock,
      navigatorLocks: makeWebLocks(true).locks
    });

    expect(summary).toMatchObject({
      executed: true,
      attemptedCount: 6,
      syncedCount: 1,
      failedCount: 2,
      nonRetryableFailedCount: 1,
      retryableFailedCount: 1
    });

    expect((await db.records.get(ID_1))?.syncStatus).toBe('synced');
    expect((await db.records.get(ID_1))?.syncedAt).toBe(TS_SERVER);

    const rec2 = await db.records.get(ID_2);
    expect(rec2?.syncStatus).toBe('sync_failed');
    expect(rec2?.syncRetryable).toBe(false);
    expect(rec2?.lastSyncFailureCode).toBe('STALE_RECORD');
    expect(rec2?.retryCount).toBe(1);
    expect(extractServerUpdatedAtFromError(rec2?.lastSyncError ?? null)).toBe(Date.parse(TS_SERVER));

    const rec3 = await db.records.get(ID_3);
    expect(rec3).toMatchObject({
      syncStatus: 'sync_failed',
      syncRetryable: true,
      retryCount: 1,
      lastSyncFailureCode: 'INTERNAL_ERROR'
    });

    // Omitted record restored cleanly without incrementing retryCount
    const rec4 = await db.records.get(ID_4);
    expect(rec4).toMatchObject({
      syncStatus: 'pending_sync',
      syncRetryable: true,
      retryCount: 0,
      lastSyncError: null
    });

    // Mid-flight edited ID_5 kept pending_sync at newer TS_SERVER without clobbering
    const rec5 = await db.records.get(ID_5);
    expect(rec5?.syncStatus).toBe('pending_sync');
    expect(rec5?.updatedAt).toBe(TS_SERVER);

    // Already synced ID_6 kept its TS_2 syncedAt
    const rec6 = await db.records.get(ID_6);
    expect(rec6?.syncedAt).toBe(TS_2);
  });

  it('5. strictly rejects invalid 200/500 responses without marking synced or incrementing retryCount', async () => {
    const db = makeDb();

    const malformedPayloads: Array<(batchId: string) => { status: number; body: unknown }> = [
      (_batchId) => ({
        status: 200,
        body: { batchId: ID_6, serverTimestamp: TS_SERVER, synced: [{ id: ID_1, status: 'created' }], failed: [] }
      }),
      (batchId) => ({
        status: 200,
        body: { batchId, serverTimestamp: 'invalid-ts', synced: [{ id: ID_1, status: 'created' }], failed: [] }
      }),
      (batchId) => ({
        status: 200,
        body: {
          batchId,
          serverTimestamp: TS_SERVER,
          synced: [
            { id: ID_1, status: 'created' },
            { id: ID_1, status: 'duplicate' }
          ],
          failed: []
        }
      }),
      (batchId) => ({
        status: 200,
        body: { batchId, serverTimestamp: TS_SERVER, synced: [{ id: ID_5, status: 'created' }], failed: [] }
      }),
      (batchId) => ({
        status: 200,
        body: { batchId, serverTimestamp: TS_SERVER, synced: [{ id: ID_1, status: 'invented' }], failed: [] }
      }),
      (batchId) => ({
        status: 200,
        body: {
          batchId,
          serverTimestamp: TS_SERVER,
          synced: [],
          failed: [{ recordIndex: 99, id: ID_1, code: 'VALIDATION_ERROR', retryable: false, message: 'Bad idx' }]
        }
      }),
      (batchId) => ({
        status: 200,
        body: {
          batchId,
          serverTimestamp: TS_SERVER,
          synced: [{ id: ID_1, status: 'created' }],
          failed: [{ recordIndex: 0, id: ID_1, code: 'INTERNAL_ERROR', retryable: true, message: 'Overlap' }]
        }
      }),
      (batchId) => ({
        status: 500,
        body: {
          error: 'STORAGE_WRITE_ERROR',
          batchId,
          serverTimestamp: TS_SERVER,
          retryable: true,
          message: 'Write error',
          synced: [{ id: ID_1, status: 'created' }],
          failed: []
        }
      })
    ];

    for (const [idx, buildResp] of malformedPayloads.entries()) {
      await db.records.clear();
      await db.records.put(makeGrowthRecord({ id: ID_1, retryCount: 0 }));

      const summary = await syncPendingRecords({
        db,
        navigatorLocks: makeWebLocks(true).locks,
        fetchImpl: async (_url, init) => {
          const req = JSON.parse(String(init?.body)) as SyncBatchRequest;
          const resp = buildResp(req.batchId);
          return jsonResponse(resp.status, resp.body);
        }
      });

      expect(summary.syncedCount, `Case ${idx} must mark 0 synced`).toBe(0);
      expect(summary.errorMessage).toBeTruthy();

      const live = await db.records.get(ID_1);
      expect(live?.syncStatus).toBe('pending_sync');
      expect(live?.retryCount).toBe(0);
    }
  });

  it('6. handles valid 500 STORAGE_WRITE_ERROR and HTTP 400/413/415 safely while halting remaining chunks', async () => {
    const db = makeDb();
    await db.records.bulkPut([
      makeGrowthRecord({ id: ID_1, createdAt: '2026-11-29T01:00:00.000Z' }),
      makeGrowthRecord({ id: ID_2, createdAt: '2026-11-29T02:00:00.000Z' }),
      makeGrowthRecord({ id: ID_3, createdAt: '2026-11-29T03:00:00.000Z' }),
      makeGrowthRecord({ id: ID_4, createdAt: '2026-11-29T04:00:00.000Z' })
    ]);

    const fetch500 = vi.fn<typeof fetch>(async (_url, init) => {
      const req = JSON.parse(String(init?.body)) as SyncBatchRequest;
      return jsonResponse(500, {
        error: 'STORAGE_WRITE_ERROR',
        batchId: req.batchId,
        serverTimestamp: TS_SERVER,
        retryable: true,
        message: 'Atomic JSON storage write failed; batch unacknowledged.',
        failed: [
          {
            recordIndex: 0,
            id: ID_1,
            code: 'INTERNAL_ERROR',
            retryable: true,
            message: 'Atomic JSON storage write failed; batch unacknowledged.'
          }
          // ID_2 omitted -> restored cleanly to pending_sync
        ]
      });
    });

    const summary500 = await syncPendingRecords({
      db,
      maxBatchSize: 2,
      fetchImpl: fetch500,
      navigatorLocks: makeWebLocks(true).locks
    });

    expect(fetch500).toHaveBeenCalledTimes(1); // Halts chunk 2
    expect(summary500.syncedCount).toBe(0);
    expect(summary500.retryableFailedCount).toBe(1);
    expect(summary500.errorMessage).toBe(
      'Atomic JSON storage write failed; batch unacknowledged.'
    );
    expect((await db.records.get(ID_1))?.syncStatus).toBe('sync_failed');
    expect((await db.records.get(ID_1))?.retryCount).toBe(1);
    expect((await db.records.get(ID_2))?.syncStatus).toBe('pending_sync');
    expect((await db.records.get(ID_3))?.syncStatus).toBe('pending_sync');

    for (const status of [400, 413, 415] as const) {
      await db.records.clear();
      await db.records.bulkPut([
        makeGrowthRecord({ id: ID_1, createdAt: '2026-11-29T01:00:00.000Z', retryCount: 0 }),
        makeGrowthRecord({ id: ID_2, createdAt: '2026-11-29T02:00:00.000Z', retryCount: 0 })
      ]);

      const batchErrFetch = vi.fn<typeof fetch>(async () =>
        jsonResponse(status, { error: 'ERR', message: `Rejected HTTP ${status}` })
      );

      const res = await syncPendingRecords({
        db,
        maxBatchSize: 1,
        fetchImpl: batchErrFetch,
        navigatorLocks: makeWebLocks(true).locks
      });

      expect(batchErrFetch).toHaveBeenCalledTimes(1);
      expect(res.syncedCount).toBe(0);
      expect(res.errorMessage).toBe(`Rejected HTTP ${status}`);
      expect((await db.records.get(ID_1))?.syncStatus).toBe('pending_sync');
      expect((await db.records.get(ID_1))?.retryCount).toBe(0);
      expect((await db.records.get(ID_2))?.syncStatus).toBe('pending_sync');
    }
  });

  it('7. handles 8s default timeout constant, timeout aborts, network errors, and external signal cancellation', async () => {
    expect(SYNC_ENDPOINT).toBe('/api/sync');
    expect(SYNC_REQUEST_TIMEOUT_MS).toBe(8000);

    const db = makeDb();
    await db.records.put(makeGrowthRecord({ id: ID_1 }));

    const hangingFetch: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('The operation was aborted.', 'AbortError')),
          { once: true }
        );
      });

    const timeoutRes = await syncPendingRecords({
      db,
      timeoutMs: 25,
      fetchImpl: hangingFetch,
      navigatorLocks: makeWebLocks(true).locks
    });
    expect(timeoutRes.retryableFailedCount).toBe(1);
    expect(timeoutRes.errorMessage).toMatch(/timed out after 25ms/i);
    expect((await db.records.get(ID_1))?.syncStatus).toBe('sync_failed');
    expect((await db.records.get(ID_1))?.syncRetryable).toBe(true);
    expect((await db.records.get(ID_1))?.retryCount).toBe(1);

    // Network failure marks retryable INTERNAL_ERROR
    const netSummary = await syncPendingRecords({
      db,
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch');
      },
      navigatorLocks: makeWebLocks(true).locks
    });
    expect(netSummary.retryableFailedCount).toBe(1);
    expect(netSummary.errorMessage).toContain('Failed to fetch');
    expect((await db.records.get(ID_1))?.retryCount).toBe(2);

    // External AbortSignal mid-request restores pending row safely
    await db.records.put(makeGrowthRecord({ id: ID_1, syncStatus: 'pending_sync', retryCount: 0 }));
    const externalController = new AbortController();
    const cancelPromise = syncPendingRecords({
      db,
      signal: externalController.signal,
      timeoutMs: 5000,
      fetchImpl: hangingFetch,
      navigatorLocks: makeWebLocks(true).locks
    });
    setTimeout(() => externalController.abort(), 15);
    const abortSummary = await cancelPromise;
    expect(abortSummary.failedCount).toBe(0);
    expect((await db.records.get(ID_1))?.syncStatus).toBe('pending_sync');
    expect((await db.records.get(ID_1))?.retryCount).toBe(0);
  });

  it('8. enforces same-tab mutex across separate lockRefs, cross-tab Web Locks, and Web-Lock-gated crash recovery', async () => {
    const db = makeDb();
    await db.records.bulkPut([
      makeGrowthRecord({ id: ID_1, syncStatus: 'syncing', retryCount: 2 }),
      makeGrowthRecord({ id: ID_2, syncStatus: 'syncing', retryCount: 1 }),
      makeGrowthRecord({ id: ID_3, syncStatus: 'pending_sync', retryCount: 0 })
    ]);

    // Without Web Locks: recovery MUST NOT reset syncing rows, while syncPendingRecords still syncs pending rows safely
    const noLockRecovery = await recoverInterruptedSyncingRecords({
      db,
      navigatorLocks: null
    });
    expect(noLockRecovery).toEqual({
      executed: false,
      skipReason: 'web_locks_unavailable',
      recoveredCount: 0,
      recoveredIds: []
    });
    expect((await db.records.get(ID_1))?.syncStatus).toBe('syncing');

    const deniedWebLocks: WebLockManagerLike = {
      request: async () => {
        throw Object.assign(new Error('SecurityError'), { name: 'SecurityError' });
      }
    };
    const errRecovery = await recoverInterruptedSyncingRecords({
      db,
      navigatorLocks: deniedWebLocks
    });
    expect(errRecovery.skipReason).toBe('web_locks_unavailable');
    expect((await db.records.get(ID_1))?.syncStatus).toBe('syncing');

    // Busy cross-tab Web Lock -> locked_by_other_tab
    const busyLock = makeWebLocks(false);
    expect(
      await syncPendingRecords({ db, navigatorLocks: busyLock.locks })
    ).toMatchObject({ executed: false, skipReason: 'locked_by_other_tab' });
    expect(busyLock.calls[0]).toEqual({ name: SYNC_WEB_LOCK_NAME, ifAvailable: true });

    // Confirmed Web Lock runs recovery while respecting excludedRecordIds
    const grantedLock = makeWebLocks(true);
    const recovered = await recoverInterruptedSyncingRecords({
      db,
      navigatorLocks: grantedLock.locks,
      excludedRecordIds: [ID_2]
    });
    expect(recovered).toEqual({
      executed: true,
      recoveredCount: 1,
      recoveredIds: [ID_1]
    });
    expect((await db.records.get(ID_1))?.syncStatus).toBe('pending_sync');
    expect((await db.records.get(ID_1))?.retryCount).toBe(2);
    expect((await db.records.get(ID_2))?.syncStatus).toBe('syncing');

    // Module-level mutex blocks overlapping same-tab call even when given a distinct lockRef
    let releaseHttp: ((r: Response) => void) | undefined;
    let didStartFetch = false;
    let signalFetchStarted!: () => void;
    const fetchStarted = new Promise<void>((resolve) => {
      signalFetchStarted = resolve;
    });
    const lockRefA = { current: false };
    const lockRefB = { current: false };

    const firstRun = syncPendingRecords({
      db,
      lockRef: lockRefA,
      navigatorLocks: makeWebLocks(true).locks,
      fetchImpl: () =>
        new Promise<Response>((resolve) => {
          releaseHttp = resolve;
          didStartFetch = true;
          signalFetchStarted();
        })
    });

    try {
      // Wait deterministically until firstRun's mocked HTTP request begins
      await Promise.race([
        fetchStarted,
        firstRun.then(() => {
          if (!didStartFetch) {
            throw new Error('Expected firstRun to start mocked HTTP fetch before resolving.');
          }
        })
      ]);

      const secondRun = await syncPendingRecords({
        db,
        lockRef: lockRefB,
        navigatorLocks: makeWebLocks(true).locks,
        fetchImpl: async () => jsonResponse(200, {})
      });
      expect(secondRun).toMatchObject({ executed: false, skipReason: 'already_syncing' });
    } finally {
      releaseHttp?.(
        jsonResponse(200, {
          batchId: '99999999-9999-4999-8999-999999999999',
          serverTimestamp: TS_SERVER,
          synced: [],
          failed: []
        })
      );
      await firstRun;
    }
  });
});
