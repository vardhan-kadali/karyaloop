import http, { type Server } from 'node:http';
import type { QueryResult, QueryResultRow } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import {
  createPostgresRecordStore,
  normalizePostgresConnectionString,
  type PgPoolLike,
  type PgQueryClientLike,
  PostgresStorageError,
  SCHEMA_ADVISORY_LOCK_NS,
  SYNC_ADVISORY_LOCK_NS
} from '../server/store/postgresStore';
import {
  getDefaultRecordStore,
  resetDefaultPostgresStoreForTests,
  resolveStoreBackendKind
} from '../server/store/recordStore';
import {
  type HealthPayload,
  PRE_M7_SCREENING_FLAG,
  PRE_M7_SCREENING_LABEL,
  type SyncBatchRequest,
  type SyncRecordPayload
} from '../server/validation/syncValidation';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';
const ID_4 = '44444444-4444-4444-8444-444444444444';
const BATCH_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BATCH_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const BATCH_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const TS_0 = '2026-11-29T05:00:00.000Z';
const TS_1 = '2026-11-29T06:00:00.1Z';
const TS_1_NORM = '2026-11-29T06:00:00.100Z';
const TS_2 = '2026-11-29T07:00:00.000Z';

interface StoredDbRow extends Record<string, unknown> {
  id_key: string;
  id: string;
  child_name: string;
  age_months: number;
  age_input_value: number;
  age_input_unit: string;
  weight_kg: number;
  height_cm: number;
  language: string;
  input_mode: string;
  raw_transcript: string;
  confirmation_method: string;
  confirmation_keyword: string | null;
  confirmed_at: string;
  screening_flag: string;
  screening_label: string;
  created_at: string;
  updated_at: string;
  synced_at: string;
  created_at_ms: number;
  updated_at_ms: number;
  is_demo_data: boolean;
}

interface MockPoolControlHooks {
  onConnect?: (attempt: number) => Promise<void> | void;
  onQuery?: (sql: string, values: unknown[] | undefined, clientId: number) => Promise<void> | void;
}

function makeQueryResult<R extends QueryResultRow>(rows: R[]): QueryResult<R> {
  return {
    rows,
    command: 'SELECT',
    rowCount: rows.length,
    oid: 0,
    fields: []
  };
}

/**
 * In-memory PostgreSQL pool double implementing MVCC snapshot commits,
 * ROLLBACK cleanup, and real async pg_advisory_xact_lock waiting across clients.
 */
function createMockPgPool(hooks: MockPoolControlHooks = {}) {
  const committedRows = new Map<string, StoredDbRow>();
  const activeLocks = new Map<string, { ownerId: number; waiters: Array<() => void> }>();
  const queryLog: Array<{ clientId: number; sql: string; values?: unknown[] }> = [];

  let nextClientId = 1;
  let connectCount = 0;
  let schemaReady = false;
  let activeCheckedOut = 0;
  let poolEnded = false;
  let upsertQueryCount = 0;

  function acquireLock(lockKey: string, clientId: number): Promise<void> {
    const existing = activeLocks.get(lockKey);
    if (!existing) {
      activeLocks.set(lockKey, { ownerId: clientId, waiters: [] });
      return Promise.resolve();
    }
    if (existing.ownerId === clientId) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      existing.waiters.push(() => {
        activeLocks.set(lockKey, { ownerId: clientId, waiters: [] });
        resolve();
      });
    });
  }

  function releaseClientLocks(clientId: number): void {
    for (const [lockKey, entry] of activeLocks.entries()) {
      if (entry.ownerId !== clientId) {
        continue;
      }
      const nextWaiter = entry.waiters.shift();
      if (nextWaiter) {
        // Transfer queue remaining waiters cleanly to the awakened owner inside nextWaiter,
        // preserving waiter FIFO order.
        const remainingWaiters = entry.waiters;
        activeLocks.delete(lockKey);
        nextWaiter();
        const transferred = activeLocks.get(lockKey);
        if (transferred && remainingWaiters.length > 0) {
          transferred.waiters.push(...remainingWaiters);
        }
      } else {
        activeLocks.delete(lockKey);
      }
    }
  }

  const pool: PgPoolLike = {
    async connect(): Promise<PgQueryClientLike> {
      connectCount += 1;
      await hooks.onConnect?.(connectCount);

      const clientId = nextClientId;
      nextClientId += 1;
      activeCheckedOut += 1;

      let released = false;
      let inTx = false;
      let txWorkingRows: Map<string, StoredDbRow> | null = null;

      return {
        async query<R extends QueryResultRow = QueryResultRow>(
          text: string,
          values?: unknown[]
        ): Promise<QueryResult<R>> {
          const normalizedSql = text.replace(/\s+/g, ' ').trim();
          queryLog.push({ clientId, sql: normalizedSql, values });
          await hooks.onQuery?.(normalizedSql, values, clientId);

          if (normalizedSql === 'BEGIN') {
            inTx = true;
            txWorkingRows = new Map(committedRows);
            return makeQueryResult<R>([]);
          }

          if (normalizedSql === 'COMMIT') {
            if (inTx && txWorkingRows) {
              committedRows.clear();
              for (const [k, v] of txWorkingRows.entries()) {
                committedRows.set(k, { ...v });
              }
            }
            inTx = false;
            txWorkingRows = null;
            releaseClientLocks(clientId);
            return makeQueryResult<R>([]);
          }

          if (normalizedSql === 'ROLLBACK') {
            inTx = false;
            txWorkingRows = null;
            releaseClientLocks(clientId);
            return makeQueryResult<R>([]);
          }

          if (normalizedSql.startsWith('SELECT pg_advisory_xact_lock')) {
            const ns = values?.[0];
            const id = values?.[1];
            await acquireLock(`${String(ns)}:${String(id)}`, clientId);
            // Refresh snapshot AFTER lock acquisition to match PostgreSQL READ COMMITTED
            // statement-level visibility once the lock unblocks.
            if (inTx) {
              txWorkingRows = new Map(committedRows);
            }
            return makeQueryResult<R>([]);
          }

          if (normalizedSql.startsWith('CREATE TABLE IF NOT EXISTS growth_records')) {
            schemaReady = true;
            return makeQueryResult<R>([]);
          }

          if (normalizedSql.startsWith('CREATE INDEX IF NOT EXISTS')) {
            return makeQueryResult<R>([]);
          }

          const activeMap = inTx && txWorkingRows ? txWorkingRows : committedRows;

          if (normalizedSql.startsWith('SELECT COUNT(*)::int AS count FROM growth_records')) {
            return makeQueryResult<R>([{ count: activeMap.size } as unknown as R]);
          }

          if (normalizedSql.includes('WHERE id_key = ANY($1::text[]) FOR UPDATE')) {
            const keys = Array.isArray(values?.[0]) ? (values[0] as string[]) : [];
            const keySet = new Set(keys.map((k) => k.toLowerCase()));
            const matched = Array.from(activeMap.values())
              .filter((r) => keySet.has(r.id_key))
              .map((r) => ({ ...r }) as unknown as R);
            return makeQueryResult<R>(matched);
          }

          if (normalizedSql.includes('FROM growth_records ORDER BY created_at_ms DESC')) {
            const sorted = Array.from(activeMap.values())
              .map((r) => ({ ...r }))
              .sort((a, b) => {
                if (b.created_at_ms !== a.created_at_ms) {
                  return b.created_at_ms - a.created_at_ms;
                }
                return a.id_key.localeCompare(b.id_key);
              });
            return makeQueryResult<R>(sorted as unknown as R[]);
          }

          if (normalizedSql.startsWith('INSERT INTO growth_records')) {
            upsertQueryCount += 1;
            const p = values ?? [];
            const idKey = String(p[0]);
            const row: StoredDbRow = {
              id_key: idKey,
              id: String(p[1]),
              child_name: String(p[2]),
              age_months: Number(p[3]),
              age_input_value: Number(p[4]),
              age_input_unit: String(p[5]),
              weight_kg: Number(p[6]),
              height_cm: Number(p[7]),
              language: String(p[8]),
              input_mode: String(p[9]),
              raw_transcript: String(p[10]),
              confirmation_method: String(p[11]),
              confirmation_keyword: (p[12] as string | null) ?? null,
              confirmed_at: String(p[13]),
              screening_flag: String(p[14]),
              screening_label: String(p[15]),
              created_at: String(p[16]),
              updated_at: String(p[17]),
              synced_at: String(p[18]),
              created_at_ms: Number(p[19]),
              updated_at_ms: Number(p[20]),
              is_demo_data: Boolean(p[21])
            };

            if (!inTx) {
              if (committedRows.has(idKey)) {
                const dupErr = new Error('duplicate key value violates unique constraint') as Error & {
                  code: string;
                };
                dupErr.code = '23505';
                throw dupErr;
              }
              committedRows.set(idKey, row);
            } else if (txWorkingRows) {
              txWorkingRows.set(idKey, row);
            }
            return makeQueryResult<R>([]);
          }

          throw new Error(`Unexpected SQL in mock pool: ${normalizedSql}`);
        },
        release() {
          if (released) {
            return;
          }
          released = true;
          inTx = false;
          txWorkingRows = null;
          releaseClientLocks(clientId);
          activeCheckedOut -= 1;
        }
      };
    },
    async end() {
      poolEnded = true;
    },
    on() {
      return pool;
    }
  };

  return {
    pool,
    committedRows,
    queryLog,
    getStats: () => ({
      connectCount,
      schemaReady,
      activeCheckedOut,
      poolEnded,
      upsertQueryCount,
      activeLocksSize: activeLocks.size
    })
  };
}

function makeRecordPayload(overrides: Partial<SyncRecordPayload> = {}): SyncRecordPayload {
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
    confirmationMethod: 'button',
    confirmationKeyword: null,
    confirmedAt: TS_0,
    screeningFlag: PRE_M7_SCREENING_FLAG,
    screeningLabel: PRE_M7_SCREENING_LABEL,
    createdAt: TS_0,
    updatedAt: TS_0,
    isDemoData: true,
    ...overrides
  };
}

function makeBatch(
  records: SyncRecordPayload[],
  batchId = BATCH_1,
  clientTimestamp = TS_2
): SyncBatchRequest {
  return { batchId, clientTimestamp, records };
}

const openServers: Server[] = [];
const originalDatabaseUrl = process.env.DATABASE_URL;
const originalLlmApiKey = process.env.LLM_API_KEY;

async function startTestServer(store: ReturnType<typeof createPostgresRecordStore>): Promise<string> {
  const app = createApp({ store, isProdStatic: false });
  const server = http.createServer(app);
  openServers.push(server);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral port.');
  }
  return `http://127.0.0.1:${addr.port}`;
}

afterEach(async () => {
  await resetDefaultPostgresStoreForTests();

  if (originalDatabaseUrl === undefined) {
    delete process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = originalDatabaseUrl;
  }

  if (originalLlmApiKey === undefined) {
    delete process.env.LLM_API_KEY;
  } else {
    process.env.LLM_API_KEY = originalLlmApiKey;
  }

  while (openServers.length > 0) {
    const srv = openServers.pop()!;
    if (srv.listening) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
});

describe('M11 Stage 1 — Store Factory & Connection String Normalization', () => {
  it('1. defaults cleanly to json-file when DATABASE_URL is absent or blank, and selects postgres when set', async () => {
    delete process.env.DATABASE_URL;
    expect(resolveStoreBackendKind()).toBe('json-file');
    const jsonDefault1 = getDefaultRecordStore();
    expect(typeof jsonDefault1.dataFilePath).toBe('string');
    const jsonHealth1 = await jsonDefault1.getHealthSnapshot();
    expect(jsonHealth1.type).toBe('json-file');

    process.env.DATABASE_URL = '   \t\n  ';
    expect(resolveStoreBackendKind()).toBe('json-file');
    expect(getDefaultRecordStore()).toBe(jsonDefault1);

    process.env.DATABASE_URL = 'postgresql://user:secret@ep-demo.aws.neon.tech/karyaloop?sslmode=require';
    expect(resolveStoreBackendKind()).toBe('postgres');
    const pgStore = getDefaultRecordStore();
    expect(pgStore).not.toBe(jsonDefault1);
    expect(pgStore.dataFilePath).toBeUndefined();
    expect(typeof pgStore.close).toBe('function');
  });

  it('2. normalizes remote TLS sslmode to verify-full while preserving loopback and uselibpqcompat URLs', () => {
    expect(
      normalizePostgresConnectionString(
        'postgresql://worker:secret@ep-cool-host-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require'
      )
    ).toBe(
      'postgresql://worker:secret@ep-cool-host-pooler.us-east-2.aws.neon.tech/neondb?sslmode=verify-full'
    );

    expect(
      normalizePostgresConnectionString('postgres://user:pass@db.example.com:5432/karyaloop')
    ).toBe('postgres://user:pass@db.example.com:5432/karyaloop?sslmode=verify-full');

    expect(
      normalizePostgresConnectionString(
        'postgresql://user:pass@db.example.com/karyaloop?sslmode=require&uselibpqcompat=true'
      )
    ).toBe('postgresql://user:pass@db.example.com/karyaloop?sslmode=require&uselibpqcompat=true');

    expect(
      normalizePostgresConnectionString('postgresql://postgres:dev@127.0.0.1:5432/karyaloop')
    ).toBe('postgresql://postgres:dev@127.0.0.1:5432/karyaloop');

    expect(() => normalizePostgresConnectionString('   ')).toThrow(PostgresStorageError);
  });
});

describe('M11 Stage 1 — PostgreSQL Adapter M6 Contract Parity & Error Sanitization', () => {
  it('3. handles partial batches, idempotency, NFKC/.1Z equivalence, STALE_RECORD, and newest-first listing', async () => {
    const mock = createMockPgPool();
    const store = createPostgresRecordStore({
      pool: mock.pool,
      retryDelayMs: 0
    });

    const healthEmpty = await store.getHealthSnapshot();
    expect(healthEmpty).toEqual({ type: 'postgres', ready: true, recordCount: 0 });
    expect(mock.getStats().schemaReady).toBe(true);

    // Invalid batch envelope fails fast before touching DB
    const connectsBeforeBadBatch = mock.getStats().connectCount;
    const badEnv = await store.syncBatch({ batchId: 'not-uuid', records: [] });
    expect(badEnv.kind).toBe('invalid_batch');
    expect(badEnv.statusCode).toBe(400);
    expect(mock.getStats().connectCount).toBe(connectsBeforeBadBatch);

    // All-invalid batch returns 200 VALIDATION_ERROR without starting a write transaction
    const allInvalid = await store.syncBatch(
      makeBatch([makeRecordPayload({ id: ID_1, weightKg: -5 })])
    );
    expect(allInvalid.kind).toBe('ok');
    if (allInvalid.kind === 'ok') {
      expect(allInvalid.body.synced).toEqual([]);
      expect(allInvalid.body.failed).toMatchObject([
        { recordIndex: 0, id: ID_1, code: 'VALIDATION_ERROR', retryable: false }
      ]);
    }
    expect(mock.getStats().upsertQueryCount).toBe(0);

    // Seed base record with .1Z timestamp
    const base = makeRecordPayload({
      id: ID_1,
      createdAt: TS_0,
      confirmedAt: TS_0,
      updatedAt: TS_1
    });
    const created = await store.syncBatch(makeBatch([base], BATCH_1));
    expect(created.kind).toBe('ok');
    if (created.kind === 'ok') {
      expect(created.body.synced).toEqual([{ id: ID_1, status: 'created' }]);
      expect(created.body.failed).toEqual([]);
    }

    const upsertsAfterCreate = mock.getStats().upsertQueryCount;
    expect(upsertsAfterCreate).toBe(1);

    // Canonical duplicate (.100Z == .1Z, trimmed/NFKC strings) -> duplicate without DB upsert
    const duplicate = makeRecordPayload({
      id: ID_1.toUpperCase(),
      childName: '  Demo Ananya  ',
      rawTranscript: `  ${base.rawTranscript}  `,
      createdAt: TS_0,
      confirmedAt: TS_0,
      updatedAt: TS_1_NORM
    });
    const dupRes = await store.syncBatch(makeBatch([duplicate], BATCH_2));
    expect(dupRes.kind).toBe('ok');
    if (dupRes.kind === 'ok') {
      expect(dupRes.body.synced).toEqual([{ id: ID_1.toUpperCase(), status: 'duplicate' }]);
      expect(dupRes.body.failed).toEqual([]);
    }
    expect(mock.getStats().upsertQueryCount).toBe(upsertsAfterCreate);

    // Partial batch: stale older ID_1, equal-ts mutated conflict? test separately below, new ID_2, invalid ID_3
    const partial = await store.syncBatch(
      makeBatch([
        makeRecordPayload({ id: ID_1, weightKg: 9.0, createdAt: TS_0, confirmedAt: TS_0, updatedAt: TS_0 }),
        makeRecordPayload({ id: ID_2, createdAt: TS_2, confirmedAt: TS_2, updatedAt: TS_2 }),
        makeRecordPayload({ id: ID_3, ageInputValue: 999 })
      ])
    );
    expect(partial.kind).toBe('ok');
    if (partial.kind === 'ok') {
      expect(partial.body.synced).toEqual([{ id: ID_2, status: 'created' }]);
      expect(partial.body.failed).toEqual([
        expect.objectContaining({
          recordIndex: 0,
          id: ID_1,
          code: 'STALE_RECORD',
          retryable: false,
          serverUpdatedAt: TS_1
        }),
        expect.objectContaining({
          recordIndex: 2,
          id: ID_3,
          code: 'VALIDATION_ERROR',
          retryable: false
        })
      ]);
    }

    // Equal timestamp + mutated field -> STALE_RECORD
    const equalConflict = await store.syncBatch(
      makeBatch([
        makeRecordPayload({
          id: ID_1,
          weightKg: 14.2,
          createdAt: TS_0,
          confirmedAt: TS_0,
          updatedAt: TS_1_NORM
        })
      ])
    );
    expect(equalConflict.kind).toBe('ok');
    if (equalConflict.kind === 'ok') {
      expect(equalConflict.body.synced).toEqual([]);
      expect(equalConflict.body.failed[0]).toMatchObject({
        recordIndex: 0,
        id: ID_1,
        code: 'STALE_RECORD',
        retryable: false,
        serverUpdatedAt: TS_1
      });
    }

    // Newer timestamp -> updated
    const updated = await store.syncBatch(
      makeBatch([
        makeRecordPayload({
          id: ID_1,
          weightKg: 12.6,
          createdAt: TS_0,
          confirmedAt: TS_0,
          updatedAt: TS_2
        })
      ])
    );
    expect(updated.kind).toBe('ok');
    if (updated.kind === 'ok') {
      expect(updated.body.synced).toEqual([{ id: ID_1, status: 'updated' }]);
    }

    const listed = await store.listRecords();
    expect(listed.count).toBe(2);
    expect(listed.records.map((r) => r.id)).toEqual([ID_2, ID_1]);
    expect(listed.records.find((r) => r.id === ID_1)?.weightKg).toBe(12.6);
    expect(mock.getStats().activeCheckedOut).toBe(0);
  });

  it('4. enforces commit-before-ack and rolls back COMMIT failures on mixed batches without leaking secrets', async () => {
    const secretUrl = 'postgresql://topsecretuser:topsecretpass@private.neon.host:5432/prod';
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      let failCommit = false;
      const mock = createMockPgPool({
        onQuery: (sql) => {
          if (failCommit && sql === 'COMMIT') {
            const err = new Error(`fatal commit write failure on ${secretUrl}`) as Error & {
              code: string;
            };
            err.code = '08006';
            throw err;
          }
        }
      });

      const store = createPostgresRecordStore({
        pool: mock.pool,
        retryDelayMs: 0
      });

      // Seed ID_1 at TS_2 and ID_4 at TS_1
      await store.syncBatch(
        makeBatch([
          makeRecordPayload({ id: ID_1, createdAt: TS_0, confirmedAt: TS_0, updatedAt: TS_2 }),
          makeRecordPayload({ id: ID_4, createdAt: TS_0, confirmedAt: TS_0, updatedAt: TS_1 })
        ])
      );

      // Next mixed batch contains:
      // [0] new ID_2 -> valid unacknowledged
      // [1] invalid ID_3 -> non-retryable VALIDATION_ERROR
      // [2] stale ID_1 -> non-retryable STALE_RECORD
      // [3] duplicate ID_4 -> valid unacknowledged (must ALSO become INTERNAL_ERROR on rollback)
      failCommit = true;
      const rolledBack = await store.syncBatch(
        makeBatch(
          [
            makeRecordPayload({ id: ID_2, createdAt: TS_1, confirmedAt: TS_1, updatedAt: TS_1 }),
            makeRecordPayload({ id: ID_3, heightCm: 0 }),
            makeRecordPayload({ id: ID_1, createdAt: TS_0, confirmedAt: TS_0, updatedAt: TS_1 }),
            makeRecordPayload({ id: ID_4, createdAt: TS_0, confirmedAt: TS_0, updatedAt: TS_1_NORM })
          ],
          BATCH_3
        )
      );

      expect(rolledBack.kind).toBe('storage_error');
      expect(rolledBack.statusCode).toBe(500);
      if (rolledBack.kind === 'storage_error') {
        expect('synced' in rolledBack.body).toBe(false);
        expect(rolledBack.body.error).toBe('STORAGE_WRITE_ERROR');
        expect(rolledBack.body.retryable).toBe(true);
        expect(rolledBack.body.message).toBe(
          'PostgreSQL storage transaction failed; batch unacknowledged.'
        );
        expect(JSON.stringify(rolledBack.body)).not.toContain('topsecretpass');
        expect(JSON.stringify(rolledBack.body)).not.toContain('private.neon.host');

        expect(rolledBack.body.failed).toEqual([
          {
            recordIndex: 0,
            id: ID_2,
            code: 'INTERNAL_ERROR',
            retryable: true,
            message: 'PostgreSQL storage transaction failed; batch unacknowledged.'
          },
          expect.objectContaining({
            recordIndex: 1,
            id: ID_3,
            code: 'VALIDATION_ERROR',
            retryable: false
          }),
          expect.objectContaining({
            recordIndex: 2,
            id: ID_1,
            code: 'STALE_RECORD',
            retryable: false,
            serverUpdatedAt: TS_2
          }),
          {
            recordIndex: 3,
            id: ID_4,
            code: 'INTERNAL_ERROR',
            retryable: true,
            message: 'PostgreSQL storage transaction failed; batch unacknowledged.'
          }
        ]);
      }

      // DB stays unchanged at 2 records, ROLLBACK logged cleanly, zero client/lock leaks
      expect(mock.committedRows.size).toBe(2);
      expect(mock.committedRows.has(ID_2)).toBe(false);
      expect(mock.queryLog.some((q) => q.sql === 'ROLLBACK')).toBe(true);
      expect(mock.getStats().activeLocksSize).toBe(0);
      expect(mock.getStats().activeCheckedOut).toBe(0);

      for (const call of errSpy.mock.calls) {
        expect(call.join(' ')).not.toContain('topsecretpass');
        expect(call.join(' ')).not.toContain('private.neon.host');
      }
    } finally {
      errSpy.mockRestore();
    }
  });

  it('5. retries transient wakeup errors on reads and sanitizes permanent DB errors cleanly', async () => {
    const secretUrl = 'postgresql://neonadmin:secretpw99@ep-secret.neon.tech/neondb';
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      let remainingTransientFails = 2;
      let permanentFail = false;

      const mock = createMockPgPool({
        onConnect: () => {
          if (permanentFail) {
            const fatalErr = new Error(`password auth failed for ${secretUrl}`) as Error & {
              code: string;
            };
            fatalErr.code = '28P01';
            throw fatalErr;
          }
          if (remainingTransientFails > 0) {
            remainingTransientFails -= 1;
            const wakeErr = new Error(`Neon compute waking for ${secretUrl}`) as Error & {
              code: string;
            };
            wakeErr.code = '57P03';
            throw wakeErr;
          }
        }
      });

      const store = createPostgresRecordStore({
        pool: mock.pool,
        retryDelayMs: 0,
        maxTransientRetries: 2
      });

      // Succeeds after 2 transient wake retries (3 connects for schema + 1 connect for health query)
      expect(await store.getHealthSnapshot()).toEqual({
        type: 'postgres',
        ready: true,
        recordCount: 0
      });
      expect(mock.getStats().connectCount).toBe(4);

      // Permanent failure degrades /api/health safely without transient retries and throws sanitized listRecords error
      permanentFail = true;
      expect(await store.getHealthSnapshot()).toEqual({
        type: 'postgres',
        ready: false,
        recordCount: 0
      });
      await expect(store.listRecords()).rejects.toThrow(
        'Server storage is unavailable or corrupted; unable to read records.'
      );
      expect(mock.getStats().connectCount).toBe(6);

      for (const call of errSpy.mock.calls) {
        expect(call.join(' ')).not.toContain('secretpw99');
        expect(call.join(' ')).not.toContain('ep-secret.neon.tech');
      }
    } finally {
      errSpy.mockRestore();
    }
  });
});

describe('M11 Stage 1 — Concurrency Regression Tests (Advisory Locking)', () => {
  it('6. serializes simultaneous batches with identical non-existent UUID via pg_advisory_xact_lock without duplicates', async () => {
    const mock = createMockPgPool();

    let signalTx1BeforeCommit!: () => void;
    const tx1Paused = new Promise<void>((resolve) => {
      signalTx1BeforeCommit = resolve;
    });
    let releaseTx1Commit!: () => void;
    const allowTx1Commit = new Promise<void>((resolve) => {
      releaseTx1Commit = resolve;
    });

    let beforeCommitCalls = 0;
    const store = createPostgresRecordStore({
      pool: mock.pool,
      retryDelayMs: 0,
      onBeforeCommit: async () => {
        beforeCommitCalls += 1;
        if (beforeCommitCalls === 1) {
          signalTx1BeforeCommit();
          await allowTx1Commit;
        }
      }
    });

    await store.getHealthSnapshot();

    const payload = makeRecordPayload({
      id: ID_1,
      createdAt: TS_0,
      confirmedAt: TS_0,
      updatedAt: TS_1
    });

    // Start Batch 1 inserting brand-new ID_1 and pause inside TX before COMMIT
    const batch1Promise = store.syncBatch(makeBatch([payload], BATCH_1));
    await tx1Paused;

    // Launch Batch 2 simultaneously with the SAME previously non-existent ID_1 while Batch 1 is still open
    const batch2Promise = store.syncBatch(makeBatch([payload], BATCH_2));

    // Give event loop a turn to confirm Batch 2 is waiting on pg_advisory_xact_lock rather than racing INSERT
    await Promise.resolve();
    await Promise.resolve();
    expect(beforeCommitCalls).toBe(1);
    expect(mock.getStats().upsertQueryCount).toBe(1);

    // Allow Batch 1 to commit -> releases advisory lock -> Batch 2 proceeds and reconciles cleanly
    releaseTx1Commit();
    const [res1, res2] = await Promise.all([batch1Promise, batch2Promise]);

    expect(res1.kind).toBe('ok');
    expect(res2.kind).toBe('ok');
    if (res1.kind === 'ok' && res2.kind === 'ok') {
      expect(res1.body.synced).toEqual([{ id: ID_1, status: 'created' }]);
      expect(res2.body.synced).toEqual([{ id: ID_1, status: 'duplicate' }]);
      expect(res1.body.failed).toEqual([]);
      expect(res2.body.failed).toEqual([]);
    }

    // Verify lock sequence: advisory xact lock happened BEFORE FOR UPDATE and BEFORE INSERT
    const tx1Queries = mock.queryLog.filter(
      (q) => !q.sql.startsWith('CREATE') && !q.sql.startsWith('SELECT COUNT')
    );
    const lockIdx = tx1Queries.findIndex(
      (q) =>
        q.sql.startsWith('SELECT pg_advisory_xact_lock') &&
        q.values?.[0] === SYNC_ADVISORY_LOCK_NS
    );
    const forUpdateIdx = tx1Queries.findIndex((q) => q.sql.includes('FOR UPDATE'));
    const insertIdx = tx1Queries.findIndex((q) => q.sql.startsWith('INSERT INTO growth_records'));
    expect(lockIdx).toBeGreaterThan(0);
    expect(forUpdateIdx).toBeGreaterThan(lockIdx);
    expect(insertIdx).toBeGreaterThan(forUpdateIdx);
    expect(mock.queryLog.some((q) => q.values?.[0] === SCHEMA_ADVISORY_LOCK_NS)).toBe(true);

    // Exactly one row stored, zero extra duplicate INSERTs for Batch 2
    expect(mock.committedRows.size).toBe(1);
    expect((await store.listRecords()).count).toBe(1);
    expect(mock.getStats().upsertQueryCount).toBe(1);
    expect(mock.getStats().activeLocksSize).toBe(0);
    expect(mock.getStats().activeCheckedOut).toBe(0);
  });

  it('7. preserves newer updates, blocks older races with STALE_RECORD, and recovers advisory locks after rollback', async () => {
    const mock = createMockPgPool();
    let signalPaused!: () => void;
    let pauseNext = true;
    const pausedPromise = new Promise<void>((resolve) => {
      signalPaused = resolve;
    });
    let releasePause!: () => void;
    const releasePromise = new Promise<void>((resolve) => {
      releasePause = resolve;
    });

    const store = createPostgresRecordStore({
      pool: mock.pool,
      retryDelayMs: 0,
      onBeforeCommit: async () => {
        if (pauseNext) {
          pauseNext = false;
          signalPaused();
          await releasePromise;
        }
      }
    });

    // Scenario A: Batch 1 creates new ID_2 at TS_2 (13.4 kg), while simultaneous Batch 2 sends older TS_1 (10.2 kg)
    const newerPromise = store.syncBatch(
      makeBatch(
        [
          makeRecordPayload({
            id: ID_2,
            weightKg: 13.4,
            createdAt: TS_0,
            confirmedAt: TS_0,
            updatedAt: TS_2
          })
        ],
        BATCH_1
      )
    );
    await pausedPromise;

    const olderPromise = store.syncBatch(
      makeBatch(
        [
          makeRecordPayload({
            id: ID_2,
            weightKg: 10.2,
            createdAt: TS_0,
            confirmedAt: TS_0,
            updatedAt: TS_1
          })
        ],
        BATCH_2
      )
    );

    releasePause();
    const [newerRes, olderRes] = await Promise.all([newerPromise, olderPromise]);

    expect(newerRes.kind).toBe('ok');
    expect(olderRes.kind).toBe('ok');
    if (newerRes.kind === 'ok' && olderRes.kind === 'ok') {
      expect(newerRes.body.synced).toEqual([{ id: ID_2, status: 'created' }]);
      expect(olderRes.body.synced).toEqual([]);
      expect(olderRes.body.failed).toEqual([
        expect.objectContaining({
          recordIndex: 0,
          id: ID_2,
          code: 'STALE_RECORD',
          retryable: false,
          serverUpdatedAt: TS_2
        })
      ]);
    }
    expect((await store.listRecords()).records[0]?.weightKg).toBe(13.4);

    // Scenario B: Batch 1 rolls back on COMMIT while Batch 2 waits on lock -> Batch 2 still succeeds cleanly
    const mockB = createMockPgPool();
    let txBBlocked!: () => void;
    const txBPaused = new Promise<void>((resolve) => {
      txBBlocked = resolve;
    });
    let releaseTxB!: () => void;
    const allowTxB = new Promise<void>((resolve) => {
      releaseTxB = resolve;
    });

    let callIndex = 0;
    const storeB = createPostgresRecordStore({
      pool: mockB.pool,
      retryDelayMs: 0,
      onBeforeCommit: async () => {
        callIndex += 1;
        if (callIndex === 1) {
          txBBlocked();
          await allowTxB;
          throw new Error('simulated commit outage');
        }
      }
    });

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const failingFirst = storeB.syncBatch(makeBatch([makeRecordPayload({ id: ID_3 })], BATCH_1));
      await txBPaused;
      const succeedingSecond = storeB.syncBatch(
        makeBatch([makeRecordPayload({ id: ID_3, weightKg: 11.9 })], BATCH_2)
      );
      releaseTxB();

      const [firstOutcome, secondOutcome] = await Promise.all([failingFirst, succeedingSecond]);
      expect(firstOutcome.kind).toBe('storage_error');
      expect(secondOutcome.kind).toBe('ok');
      if (secondOutcome.kind === 'ok') {
        expect(secondOutcome.body.synced).toEqual([{ id: ID_3, status: 'created' }]);
      }
      expect((await storeB.listRecords()).records.map((r) => r.weightKg)).toEqual([11.9]);
      expect(mockB.getStats().activeLocksSize).toBe(0);
      expect(mockB.getStats().activeCheckedOut).toBe(0);
    } finally {
      errSpy.mockRestore();
    }
  });

  it('8. integrates cleanly with Express routes (/api/health, /api/sync, /api/records) and drains pool via close()', async () => {
    delete process.env.LLM_API_KEY;
    const mock = createMockPgPool();
    const store = createPostgresRecordStore({
      pool: mock.pool,
      retryDelayMs: 0
    });

    const baseUrl = await startTestServer(store);

    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as HealthPayload;
    expect(healthJson.storage).toEqual({ type: 'postgres', ready: true, recordCount: 0 });
    expect(healthJson.llm).toEqual({ configured: false, status: 'key not set' });

    const syncRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makeBatch([makeRecordPayload({ id: ID_1 })], BATCH_1))
    });
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as { synced: Array<{ id: string; status: string }> };
    expect(syncJson.synced).toEqual([{ id: ID_1, status: 'created' }]);

    const recordsRes = await fetch(`${baseUrl}/api/records`);
    expect(recordsRes.status).toBe(200);
    const recordsJson = (await recordsRes.json()) as { count: number; records: Array<{ id: string }> };
    expect(recordsJson.count).toBe(1);
    expect(recordsJson.records[0].id).toBe(ID_1);

    await store.close?.();
    await store.close?.();
    expect(mock.getStats().poolEnded).toBe(true);
    expect(mock.getStats().activeCheckedOut).toBe(0);
  });
});

describe('M11 Stage 1.1 — Additional Audit Regression Tests', () => {
  it('9. processes intra-batch duplicate UUID with increasing updatedAt in order and leaves one final row', async () => {
    const mock = createMockPgPool();
    const store = createPostgresRecordStore({
      pool: mock.pool,
      retryDelayMs: 0
    });

    const outcome = await store.syncBatch(
      makeBatch(
        [
          makeRecordPayload({
            id: ID_1,
            weightKg: 10.1,
            createdAt: TS_0,
            confirmedAt: TS_0,
            updatedAt: TS_1
          }),
          makeRecordPayload({
            id: ID_1,
            weightKg: 13.8,
            createdAt: TS_0,
            confirmedAt: TS_0,
            updatedAt: TS_2
          })
        ],
        BATCH_1
      )
    );

    expect(outcome.kind).toBe('ok');
    expect(outcome.statusCode).toBe(200);
    if (outcome.kind === 'ok') {
      expect(outcome.body.synced).toEqual([
        { id: ID_1, status: 'created' },
        { id: ID_1, status: 'updated' }
      ]);
      expect(outcome.body.failed).toEqual([]);
    }

    expect(mock.committedRows.size).toBe(1);
    expect(mock.getStats().upsertQueryCount).toBe(1);
    const listed = await store.listRecords();
    expect(listed.count).toBe(1);
    expect(listed.records[0].weightKg).toBe(13.8);
    expect(listed.records[0].updatedAt).toBe(TS_2);
    expect(mock.getStats().activeCheckedOut).toBe(0);
  });

  it('10. rolls back cleanly on mid-batch UPSERT failure, returns zero synced acks, and releases client', async () => {
    const secretUrl = 'postgresql://dbadmin:midbatchsecret@db.internal:5432/karyaloop';
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      let injectOnSecondBatchUpsert = false;
      let batchUpsertCount = 0;

      const mock = createMockPgPool({
        onQuery: (sql) => {
          if (injectOnSecondBatchUpsert && sql.startsWith('INSERT INTO growth_records')) {
            batchUpsertCount += 1;
            if (batchUpsertCount === 2) {
              const err = new Error(`mid-batch insert constraint error on ${secretUrl}`) as Error & {
                code: string;
              };
              err.code = '23514';
              throw err;
            }
          }
        }
      });

      const store = createPostgresRecordStore({
        pool: mock.pool,
        retryDelayMs: 0
      });

      // Seed one committed baseline record before the failing mid-batch write
      const seedRes = await store.syncBatch(
        makeBatch([makeRecordPayload({ id: ID_1, weightKg: 10.5 })], BATCH_1)
      );
      expect(seedRes.kind).toBe('ok');

      // Mixed batch: two valid creates + one non-retryable VALIDATION_ERROR; fail on 2nd UPSERT
      injectOnSecondBatchUpsert = true;
      const outcome = await store.syncBatch(
        makeBatch(
          [
            makeRecordPayload({ id: ID_2, weightKg: 11.1 }),
            makeRecordPayload({ id: ID_4, weightKg: 12.2 }),
            makeRecordPayload({ id: ID_3, weightKg: 0 })
          ],
          BATCH_2
        )
      );

      expect(outcome.kind).toBe('storage_error');
      expect(outcome.statusCode).toBe(500);
      if (outcome.kind === 'storage_error') {
        expect('synced' in outcome.body).toBe(false);
        expect(outcome.body.error).toBe('STORAGE_WRITE_ERROR');
        expect(outcome.body.retryable).toBe(true);
        expect(outcome.body.message).toBe(
          'PostgreSQL storage transaction failed; batch unacknowledged.'
        );
        expect(JSON.stringify(outcome.body)).not.toContain('midbatchsecret');
        expect(JSON.stringify(outcome.body)).not.toContain('db.internal');
        expect(outcome.body.failed).toEqual([
          {
            recordIndex: 0,
            id: ID_2,
            code: 'INTERNAL_ERROR',
            retryable: true,
            message: 'PostgreSQL storage transaction failed; batch unacknowledged.'
          },
          {
            recordIndex: 1,
            id: ID_4,
            code: 'INTERNAL_ERROR',
            retryable: true,
            message: 'PostgreSQL storage transaction failed; batch unacknowledged.'
          },
          expect.objectContaining({
            recordIndex: 2,
            id: ID_3,
            code: 'VALIDATION_ERROR',
            retryable: false
          })
        ]);
      }

      expect(mock.queryLog.some((q) => q.sql === 'ROLLBACK')).toBe(true);
      expect(mock.committedRows.size).toBe(1);
      expect(mock.committedRows.has(ID_1)).toBe(true);
      expect(mock.committedRows.has(ID_2)).toBe(false);
      expect(mock.committedRows.has(ID_4)).toBe(false);
      expect(mock.getStats().activeLocksSize).toBe(0);
      expect(mock.getStats().activeCheckedOut).toBe(0);
    } finally {
      errSpy.mockRestore();
    }
  });

  it('11. Express GET /api/records returns sanitized HTTP 500 STORAGE_READ_ERROR when PostgreSQL read fails', async () => {
    const secretHost = 'ep-secret-read-host.aws.neon.tech';
    const rawDriverMsg = `ECONNRESET reading postgresql://reader:readpw123@${secretHost}:5432/prod — SSL socket closed`;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const mock = createMockPgPool({
        onQuery: (sql) => {
          if (sql.includes('ORDER BY created_at_ms DESC')) {
            const err = new Error(rawDriverMsg) as Error & { code: string };
            err.code = '42P01';
            throw err;
          }
        }
      });

      const store = createPostgresRecordStore({
        pool: mock.pool,
        retryDelayMs: 0
      });
      const baseUrl = await startTestServer(store);

      const res = await fetch(`${baseUrl}/api/records`);
      expect(res.status).toBe(500);
      const text = await res.text();

      expect(JSON.parse(text)).toEqual({
        error: 'STORAGE_READ_ERROR',
        message: 'Server storage is unavailable or corrupted; unable to read records.'
      });
      expect(text).not.toContain('readpw123');
      expect(text).not.toContain(secretHost);
      expect(text).not.toContain('SSL socket closed');
      expect(text).not.toContain('ECONNRESET');
      expect(text).not.toContain('42P01');
      expect(mock.getStats().activeCheckedOut).toBe(0);
    } finally {
      errSpy.mockRestore();
    }
  });
});
