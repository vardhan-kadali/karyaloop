import fs from 'node:fs/promises';
import http, { type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import { createJsonRecordStore } from '../server/store/jsonStore';
import type { GrowthRecordStore } from '../server/store/recordStore';
import {
  EXTRACT_CLIENT_TIMEOUT_MS,
  requestOptionalLlmExtract
} from '../src/services/extractClient';
import { createKaryaLoopDb, KARYALOOP_DB_NAME, type KaryaLoopDB } from '../src/storage/db';
import { PRE_M7_SCREENING_FLAG, PRE_M7_SCREENING_LABEL } from '../src/storage/growthStorage';
import {
  SYNC_ENDPOINT,
  SYNC_REQUEST_TIMEOUT_MS,
  syncPendingRecords,
  type WebLockManagerLike
} from '../src/storage/syncManager';
import type { GrowthRecord, HealthPayload, SyncBatchRequest } from '../src/types/growth';
import {
  COLD_START_API_TIMEOUT_MS,
  createStaleGuardedHealthProbeRunner,
  isLoopbackHostname,
  LOCAL_EXTRACT_TIMEOUT_MS,
  LOCAL_HEALTH_PROBE_TIMEOUT_MS,
  LOCAL_SYNC_TIMEOUT_MS,
  resolveRuntimeApiTimeouts,
  SLOW_WAKE_NOTICE_DELAY_MS,
  startSlowWakeWatch
} from '../src/utils/networkTimeouts';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const TS_1 = '2026-11-29T06:00:00.000Z';
const TS_SERVER = '2026-11-29T08:00:00.000Z';

const openedDbs: KaryaLoopDB[] = [];
const openServers: Server[] = [];
const tempDirs: string[] = [];
const originalLlmKey = process.env.LLM_API_KEY;

function makeDb(): KaryaLoopDB {
  const db = createKaryaLoopDb(KARYALOOP_DB_NAME, {
    indexedDB: new IDBFactory(),
    IDBKeyRange
  });
  openedDbs.push(db);
  return db;
}

function makeWebLocks(): WebLockManagerLike {
  return {
    async request<T>(
      _name: string,
      _options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean },
      callback: (lock: unknown | null) => Promise<T> | T
    ): Promise<T> {
      return callback({ granted: true });
    }
  };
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

async function startServer(
  options: Parameters<typeof createApp>[0]
): Promise<{ baseUrl: string }> {
  const app = createApp(options);
  const server = http.createServer(app);
  openServers.push(server);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral test port.');
  }
  return { baseUrl: `http://127.0.0.1:${addr.port}` };
}

afterEach(async () => {
  vi.useRealTimers();

  if (originalLlmKey === undefined) {
    delete process.env.LLM_API_KEY;
  } else {
    process.env.LLM_API_KEY = originalLlmKey;
  }

  for (const db of openedDbs.splice(0)) {
    db.close();
  }

  while (openServers.length > 0) {
    const srv = openServers.pop()!;
    if (srv.listening) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('M11 Stage 2 — Runtime Timeouts & Stale Health-Probe Protection', () => {
  it('1. preserves exported M6/M9 constants and selects loopback (3s/8s/10s) vs remote (65s) timeouts', () => {
    expect(SYNC_ENDPOINT).toBe('/api/sync');
    expect(SYNC_REQUEST_TIMEOUT_MS).toBe(8000);
    expect(EXTRACT_CLIENT_TIMEOUT_MS).toBe(10000);
    expect(LOCAL_HEALTH_PROBE_TIMEOUT_MS).toBe(3000);
    expect(LOCAL_SYNC_TIMEOUT_MS).toBe(SYNC_REQUEST_TIMEOUT_MS);
    expect(LOCAL_EXTRACT_TIMEOUT_MS).toBe(EXTRACT_CLIENT_TIMEOUT_MS);
    expect(COLD_START_API_TIMEOUT_MS).toBe(65000);
    expect(SLOW_WAKE_NOTICE_DELAY_MS).toBe(4000);

    for (const host of ['localhost', '127.0.0.1', '::1', '[::1]', 'dev.localhost', '', null, undefined]) {
      expect(isLoopbackHostname(host)).toBe(true);
      expect(resolveRuntimeApiTimeouts({ hostname: host })).toEqual({
        isRemoteOrigin: false,
        healthTimeoutMs: 3000,
        syncTimeoutMs: 8000,
        extractTimeoutMs: 10000,
        slowWakeDelayMs: 4000
      });
    }

    for (const remoteHost of ['karyaloop.onrender.com', 'app.example.org', '10.24.5.12']) {
      expect(isLoopbackHostname(remoteHost)).toBe(false);
      expect(resolveRuntimeApiTimeouts({ hostname: remoteHost, protocol: 'https:' })).toEqual({
        isRemoteOrigin: true,
        healthTimeoutMs: 65000,
        syncTimeoutMs: 65000,
        extractTimeoutMs: 65000,
        slowWakeDelayMs: 4000
      });
    }
  });

  it('2. suppresses stale health-probe responses, aborts superseded controllers, and toggles waking banner cleanly at 4s', async () => {
    vi.useFakeTimers();

    const runner = createStaleGuardedHealthProbeRunner();
    const wakingStates: boolean[] = [];

    let resolveProbe1!: (resp: Response) => void;
    let probe1Aborted = false;
    let callNum = 0;

    const fakeFetch: typeof fetch = (_input, init) => {
      callNum += 1;
      const myCall = callNum;
      if (myCall === 1) {
        init?.signal?.addEventListener(
          'abort',
          () => {
            probe1Aborted = true;
          },
          { once: true }
        );
        return new Promise<Response>((resolve) => {
          resolveProbe1 = resolve;
        });
      }

      const payload: HealthPayload = {
        status: 'ok',
        service: 'karyaloop',
        timestamp: TS_SERVER,
        storage: { type: 'postgres', ready: true, recordCount: 3 },
        llm: { configured: false, status: 'key not set' }
      };
      return Promise.resolve(new Response(JSON.stringify(payload), { status: 200 }));
    };

    const probe1Promise = runner.probe({
      timeoutMs: 65000,
      slowWakeDelayMs: 4000,
      fetchImpl: fakeFetch,
      onSlowWakeChange: (waking) => wakingStates.push(waking)
    });

    // Advance past 4s slow-wake delay -> waking banner activates cleanly
    await vi.advanceTimersByTimeAsync(4001);
    expect(wakingStates).toEqual([true]);

    // Overlapping second probe supersedes probe #1 cleanly and cancels active waking notice
    const probe2Result = await runner.probe({
      timeoutMs: 65000,
      slowWakeDelayMs: 4000,
      fetchImpl: fakeFetch,
      onSlowWakeChange: (waking) => wakingStates.push(waking)
    });

    expect(probe1Aborted).toBe(true);
    expect(probe2Result.kind).toBe('ok');
    expect(probe2Result.reachable).toBe(true);
    expect(probe2Result.storageReady).toBe(true);
    expect(probe2Result.health?.storage.recordCount).toBe(3);

    // Even if probe #1 resolves later with failure/stale body, runner marks it stale without overwriting newer state
    resolveProbe1(new Response('not-used', { status: 503 }));
    const probe1Result = await probe1Promise;
    expect(probe1Result.kind).toBe('stale');
    expect(probe1Result.reachable).toBe(false);
    expect(wakingStates).toEqual([true, false]);

    // Verify cancelActive() & startSlowWakeWatch() cleanup when cancelled mid-wait
    const watchEvents: boolean[] = [];
    const stopWatch = startSlowWakeWatch({
      timeoutMs: 65000,
      slowWakeDelayMs: 4000,
      onSlowWakeChange: (w) => watchEvents.push(w)
    });
    await vi.advanceTimersByTimeAsync(4001);
    expect(watchEvents).toEqual([true]);
    stopWatch();
    expect(watchEvents).toEqual([true, false]);

    // Loopback short timeout never fires the 4s slow-wake notice
    const localWatchEvents: boolean[] = [];
    const stopLocal = startSlowWakeWatch({
      timeoutMs: 3000,
      slowWakeDelayMs: 4000,
      onSlowWakeChange: (w) => localWatchEvents.push(w)
    });
    await vi.advanceTimersByTimeAsync(5000);
    stopLocal();
    expect(localWatchEvents).toEqual([]);

    // Active runner cancel resets waking flag cleanly
    const hangingRunner = createStaleGuardedHealthProbeRunner();
    const cancelFlags: boolean[] = [];
    const hangingPromise = hangingRunner.probe({
      timeoutMs: 65000,
      slowWakeDelayMs: 4000,
      fetchImpl: (_u, init) =>
        new Promise((_res, rej) => {
          init?.signal?.addEventListener(
            'abort',
            () => rej(new DOMException('Aborted', 'AbortError')),
            { once: true }
          );
        }),
      onSlowWakeChange: (w) => cancelFlags.push(w)
    });
    await vi.advanceTimersByTimeAsync(4001);
    expect(cancelFlags).toEqual([true]);
    hangingRunner.cancelActive();
    const cancelledRes = await hangingPromise;
    expect(cancelledRes.kind).toBe('stale');
    expect(cancelFlags).toEqual([true, false]);
  });
});

describe('M11 Stage 2 — Cold-Start Sync, Extract & Render Proxy Resilience', () => {
  it('3. allows slow (>10s) remote sync and optional extraction under 65s override while preventing auto-resend on timeout', async () => {
    const db = makeDb();
    await db.records.put(makeGrowthRecord({ id: ID_1 }));
    const remoteTimeouts = resolveRuntimeApiTimeouts({ hostname: 'karyaloop.onrender.com' });

    // Confirm remote syncPendingRecords arms a 65000ms timer (not 8000ms) and reconciles cleanly
    const timeoutDelays: number[] = [];
    const realSetTimeout = globalThis.setTimeout;
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      fn: (...args: unknown[]) => void,
      delay?: number,
      ...args: unknown[]
    ) => {
      if (typeof delay === 'number') {
        timeoutDelays.push(delay);
      }
      return realSetTimeout(fn, delay, ...args);
    }) as typeof setTimeout);

    let syncSummary: Awaited<ReturnType<typeof syncPendingRecords>>;
    try {
      let sentBatchCount = 0;
      let releaseSlowSync!: () => void;
      const slowSyncGate = new Promise<void>((resolve) => {
        releaseSlowSync = resolve;
      });
      let signalSyncStarted!: () => void;
      const syncStarted = new Promise<void>((resolve) => {
        signalSyncStarted = resolve;
      });

      const slowSyncFetch: typeof fetch = (_url, init) => {
        sentBatchCount += 1;
        const body = JSON.parse(String(init?.body)) as SyncBatchRequest;
        signalSyncStarted();
        return slowSyncGate.then(
          () =>
            new Response(
              JSON.stringify({
                batchId: body.batchId,
                serverTimestamp: TS_SERVER,
                synced: [{ id: ID_1, status: 'created' }],
                failed: []
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
        );
      };

      const syncPromise = syncPendingRecords({
        db,
        timeoutMs: remoteTimeouts.syncTimeoutMs,
        fetchImpl: slowSyncFetch,
        navigatorLocks: makeWebLocks()
      });
      await syncStarted;
      expect(timeoutDelays).toContain(65000);
      releaseSlowSync();
      syncSummary = await syncPromise;
      expect(sentBatchCount).toBe(1);
    } finally {
      setTimeoutSpy.mockRestore();
    }

    expect(syncSummary.syncedCount).toBe(1);
    expect(syncSummary.failedCount).toBe(0);
    expect((await db.records.get(ID_1))?.syncStatus).toBe('synced');

    // Never automatically resends within same cycle when a request exceeds timeoutMs
    await db.records.put(makeGrowthRecord({ id: ID_1, syncStatus: 'pending_sync', retryCount: 0 }));
    let timeoutAttempts = 0;
    const hangingSyncFetch: typeof fetch = (_url, init) => {
      timeoutAttempts += 1;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('The operation was aborted.', 'AbortError')),
          { once: true }
        );
      });
    };

    const timedOutSummary = await syncPendingRecords({
      db,
      timeoutMs: 30,
      fetchImpl: hangingSyncFetch,
      navigatorLocks: makeWebLocks()
    });

    expect(timeoutAttempts).toBe(1);
    expect(timedOutSummary.retryableFailedCount).toBe(1);
    expect((await db.records.get(ID_1))?.syncStatus).toBe('sync_failed');
    expect((await db.records.get(ID_1))?.syncRetryable).toBe(true);

    // Slow cold-start optional AI extract (>10s, 15s total) succeeds under 65s override
    vi.useFakeTimers();
    const slowExtractFetch: typeof fetch = () =>
      new Promise<Response>((resolve) => {
        setTimeout(() => {
          resolve(
            new Response(
              JSON.stringify({
                ok: true,
                provider: 'openai_compatible',
                model: 'gpt-4o-mini',
                suggestionOnly: true,
                parsed: {
                  childName: 'Demo Ananya',
                  ageMonths: 24,
                  ageInputValue: 2,
                  ageInputUnit: 'years',
                  weightKg: 11.5,
                  heightCm: 86.2,
                  unassignedNumbers: [],
                  detectedLanguage: 'te',
                  confidence: 'high',
                  missingFields: [],
                  warnings: [],
                  parserSource: 'llm_optional'
                }
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            )
          );
        }, 15000);
      });

    const extractPromise = requestOptionalLlmExtract({
      request: { transcript: 'Demo Ananya 2 years 11.5 kg 86.2 cm', language: 'te' },
      timeoutMs: remoteTimeouts.extractTimeoutMs,
      fetchImpl: slowExtractFetch
    });
    await vi.advanceTimersByTimeAsync(15000);
    const extractResult = await extractPromise;

    expect(extractResult.ok).toBe(true);
    if (extractResult.ok) {
      expect(extractResult.data.parsed.childName).toBe('Demo Ananya');
    }
  });

  it('4. safely handles Render HTML 502/503 proxy pages and HTML 200 boot pages, then reconciles idempotently on retry', async () => {
    const db = makeDb();
    await db.records.put(makeGrowthRecord({ id: ID_1, syncStatus: 'pending_sync', retryCount: 0 }));

    // 502 HTML Bad Gateway from cold-starting Render proxy
    const proxy502 = await syncPendingRecords({
      db,
      fetchImpl: async () =>
        new Response('<!doctype html><html><body><h1>502 Bad Gateway</h1></body></html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' }
        }),
      navigatorLocks: makeWebLocks()
    });
    expect(proxy502.retryableFailedCount).toBe(1);
    expect((await db.records.get(ID_1))?.syncStatus).toBe('sync_failed');
    expect((await db.records.get(ID_1))?.syncRetryable).toBe(true);
    expect((await db.records.get(ID_1))?.lastSyncFailureCode).toBe('INTERNAL_ERROR');

    // 503 HTML Service Unavailable on second attempt keeps row retryable
    const proxy503 = await syncPendingRecords({
      db,
      fetchImpl: async () =>
        new Response('<!doctype html><html><body>Waking service...</body></html>', {
          status: 503,
          headers: { 'Content-Type': 'text/html' }
        }),
      navigatorLocks: makeWebLocks()
    });
    expect(proxy503.retryableFailedCount).toBe(1);
    expect((await db.records.get(ID_1))?.retryCount).toBe(2);

    // HTML 200 interstitial page restores pending cleanly without throwing
    const html200 = await syncPendingRecords({
      db,
      fetchImpl: async () =>
        new Response('<!doctype html><html><body>Starting instance...</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' }
        }),
      navigatorLocks: makeWebLocks()
    });
    expect(html200.failedCount).toBe(0);
    expect((await db.records.get(ID_1))?.syncStatus).toBe('pending_sync');

    // Subsequent retry succeeds idempotently when backend responds (e.g. duplicate if prior write committed)
    const recovered = await syncPendingRecords({
      db,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as SyncBatchRequest;
        return new Response(
          JSON.stringify({
            batchId: body.batchId,
            serverTimestamp: TS_SERVER,
            synced: [{ id: ID_1, status: 'duplicate' }],
            failed: []
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
      navigatorLocks: makeWebLocks()
    });
    expect(recovered.syncedCount).toBe(1);
    expect((await db.records.get(ID_1))?.syncStatus).toBe('synced');
  });
});

describe('M11 Stage 2 — /api/livez, /api/health & render.yaml Verification', () => {
  it('5. GET /api/livez returns immediate HTTP 200 without calling the record store while preserving GET /api/health', async () => {
    delete process.env.LLM_API_KEY;

    const getHealthSpy = vi.fn<GrowthRecordStore['getHealthSnapshot']>(async () => {
      throw new Error('DB offline');
    });
    const listRecordsSpy = vi.fn<GrowthRecordStore['listRecords']>(async () => {
      throw new Error('DB offline');
    });
    const syncBatchSpy = vi.fn<GrowthRecordStore['syncBatch']>(async () => {
      throw new Error('DB offline');
    });

    const failingStore: GrowthRecordStore = {
      getHealthSnapshot: getHealthSpy,
      listRecords: listRecordsSpy,
      syncBatch: syncBatchSpy
    };

    const { baseUrl: livezBase } = await startServer({
      store: failingStore,
      isProdStatic: false
    });

    const livezRes = await fetch(`${livezBase}/api/livez`);
    expect(livezRes.status).toBe(200);
    expect(livezRes.headers.get('content-type')).toContain('application/json');
    const livezJson = (await livezRes.json()) as {
      status: string;
      service: string;
      live: boolean;
      timestamp: string;
    };
    expect(livezJson.status).toBe('ok');
    expect(livezJson.service).toBe('karyaloop');
    expect(livezJson.live).toBe(true);
    expect(Number.isNaN(Date.parse(livezJson.timestamp))).toBe(false);

    // Crucial: /api/livez MUST NOT query or depend on the store
    expect(getHealthSpy).not.toHaveBeenCalled();
    expect(listRecordsSpy).not.toHaveBeenCalled();
    expect(syncBatchSpy).not.toHaveBeenCalled();

    // Preserve exact /api/health contract using real json store
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'karyaloop-m11-livez-'));
    tempDirs.push(dir);
    const jsonStore = createJsonRecordStore({ dataFilePath: path.join(dir, 'records.json') });
    const { baseUrl: healthBase } = await startServer({ store: jsonStore, isProdStatic: false });

    const healthRes = await fetch(`${healthBase}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as HealthPayload;
    expect(healthJson.status).toBe('ok');
    expect(healthJson.service).toBe('karyaloop');
    expect(Number.isNaN(Date.parse(healthJson.timestamp))).toBe(false);
    expect(healthJson.storage).toEqual({ type: 'json-file', ready: true, recordCount: 0 });
    expect(healthJson.llm).toEqual({ configured: false, status: 'key not set' });
  });

  it('6. validates render.yaml free Blueprint configuration and secret safety', async () => {
    const yamlPath = path.join(process.cwd(), 'render.yaml');
    const raw = await fs.readFile(yamlPath, 'utf8');

    expect(raw).toContain('type: web');
    expect(raw).toContain('runtime: node');
    expect(raw).toContain('plan: free');
    expect(raw).toContain('buildCommand: npm ci --include=dev && npm run build && npm run build:server');
    expect(raw).toContain('startCommand: npm start');
    expect(raw).toContain('healthCheckPath: /api/livez');
    expect(raw).toMatch(/- key: NODE_ENV\s+value: production/);
    expect(raw).toMatch(/- key: NODE_VERSION\s+value: ["']?20\.18\.0["']?/);
    expect(raw).toMatch(/- key: DATABASE_URL\s+sync: false/);

    // Must not configure, require, or expose LLM_API_KEY or real credentials in render.yaml
    expect(raw).not.toContain('LLM_API_KEY');
    expect(raw).not.toContain('VITE_');
    expect(raw).not.toMatch(/postgres(?:ql)?:\/\//i);
    expect(raw).not.toMatch(/\bsk-[A-Za-z0-9]{10,}/);
    expect(raw).not.toMatch(/\bAIza[A-Za-z0-9_-]{10,}/);
  });
});
