import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import {
  arePayloadsCanonicallyEqual,
  type HealthPayload,
  parseStrictUtcMs,
  type ServerGrowthRecord,
  type ServerRecordsListResponse,
  type SyncItemFailure,
  type SyncItemSuccess,
  type SyncRecordPayload,
  validateSyncBatchEnvelope,
  validateSyncRecordPayload
} from '../validation/syncValidation';
import type { GrowthRecordStore, SyncBatchOutcome } from './recordStore';

export const DEFAULT_PG_MAX_POOL_SIZE = 5;
export const DEFAULT_PG_IDLE_TIMEOUT_MS = 30_000;
export const DEFAULT_PG_CONNECTION_TIMEOUT_MS = 10_000;
export const DEFAULT_PG_RETRY_DELAY_MS = 250;
export const DEFAULT_PG_MAX_TRANSIENT_RETRIES = 2;

// Fixed signed 32-bit advisory lock keys keep transactions non-blocking for disjoint read paths
// while strictly serializing schema bootstrap and concurrent syncBatch upserts/conflict checks.
export const SCHEMA_ADVISORY_LOCK_NS = 0x4b4c4444;
export const SCHEMA_ADVISORY_LOCK_ID = 1;
export const SYNC_ADVISORY_LOCK_NS = 0x4b4c5359;
export const SYNC_ADVISORY_LOCK_ID = 1;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const WEAK_SSL_MODES = new Set(['prefer', 'require', 'verify-ca']);
const TRANSIENT_ERROR_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'EPIPE',
  'ENOTFOUND',
  '57P03',
  '57P01',
  '08000',
  '08001',
  '08003',
  '08004',
  '08006'
]);

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS growth_records (
  id_key TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  child_name TEXT NOT NULL,
  age_months DOUBLE PRECISION NOT NULL,
  age_input_value DOUBLE PRECISION NOT NULL,
  age_input_unit TEXT NOT NULL CHECK (age_input_unit IN ('years', 'months')),
  weight_kg DOUBLE PRECISION NOT NULL,
  height_cm DOUBLE PRECISION NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('en', 'te', 'hi')),
  input_mode TEXT NOT NULL CHECK (input_mode IN ('voice', 'sample_clip', 'typed')),
  raw_transcript TEXT NOT NULL,
  confirmation_method TEXT NOT NULL,
  confirmation_keyword TEXT,
  confirmed_at TEXT NOT NULL,
  screening_flag TEXT NOT NULL CHECK (screening_flag IN ('demo_ok', 'demo_review', 'unscreened')),
  screening_label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  synced_at TEXT NOT NULL,
  created_at_ms BIGINT NOT NULL,
  updated_at_ms BIGINT NOT NULL,
  is_demo_data BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_demo_data = TRUE)
)
`.trim();

const CREATE_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS idx_growth_records_created_at_ms
  ON growth_records (created_at_ms DESC, id_key ASC)
`.trim();

const RECORD_COLUMNS = `
  id_key,
  id,
  child_name,
  age_months,
  age_input_value,
  age_input_unit,
  weight_kg,
  height_cm,
  language,
  input_mode,
  raw_transcript,
  confirmation_method,
  confirmation_keyword,
  confirmed_at,
  screening_flag,
  screening_label,
  created_at,
  updated_at,
  synced_at,
  is_demo_data
`.trim();

const UPSERT_RECORD_SQL = `
INSERT INTO growth_records (
  id_key,
  id,
  child_name,
  age_months,
  age_input_value,
  age_input_unit,
  weight_kg,
  height_cm,
  language,
  input_mode,
  raw_transcript,
  confirmation_method,
  confirmation_keyword,
  confirmed_at,
  screening_flag,
  screening_label,
  created_at,
  updated_at,
  synced_at,
  created_at_ms,
  updated_at_ms,
  is_demo_data
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
  $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22
)
ON CONFLICT (id_key) DO UPDATE SET
  id = EXCLUDED.id,
  child_name = EXCLUDED.child_name,
  age_months = EXCLUDED.age_months,
  age_input_value = EXCLUDED.age_input_value,
  age_input_unit = EXCLUDED.age_input_unit,
  weight_kg = EXCLUDED.weight_kg,
  height_cm = EXCLUDED.height_cm,
  language = EXCLUDED.language,
  input_mode = EXCLUDED.input_mode,
  raw_transcript = EXCLUDED.raw_transcript,
  confirmation_method = EXCLUDED.confirmation_method,
  confirmation_keyword = EXCLUDED.confirmation_keyword,
  confirmed_at = EXCLUDED.confirmed_at,
  screening_flag = EXCLUDED.screening_flag,
  screening_label = EXCLUDED.screening_label,
  created_at = EXCLUDED.created_at,
  updated_at = EXCLUDED.updated_at,
  synced_at = EXCLUDED.synced_at,
  created_at_ms = EXCLUDED.created_at_ms,
  updated_at_ms = EXCLUDED.updated_at_ms,
  is_demo_data = EXCLUDED.is_demo_data
`.trim();

export interface PgQueryClientLike {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<R>>;
  release: (err?: Error | boolean) => void;
}

export interface PgPoolLike {
  connect: () => Promise<PgQueryClientLike>;
  end: () => Promise<void>;
  on?: (event: 'error', listener: (err: Error) => void) => unknown;
}

export interface PostgresStoreOptions {
  connectionString?: string;
  pool?: PgPoolLike;
  maxPoolSize?: number;
  idleTimeoutMs?: number;
  connectionTimeoutMs?: number;
  retryDelayMs?: number;
  maxTransientRetries?: number;
  onBeforeCommit?: () => Promise<void> | void;
}

interface PostgresGrowthRow extends QueryResultRow {
  id_key: unknown;
  id: unknown;
  child_name: unknown;
  age_months: unknown;
  age_input_value: unknown;
  age_input_unit: unknown;
  weight_kg: unknown;
  height_cm: unknown;
  language: unknown;
  input_mode: unknown;
  raw_transcript: unknown;
  confirmation_method: unknown;
  confirmation_keyword: unknown;
  confirmed_at: unknown;
  screening_flag: unknown;
  screening_label: unknown;
  created_at: unknown;
  updated_at: unknown;
  synced_at: unknown;
  is_demo_data: unknown;
}

interface HealthCountRow extends QueryResultRow {
  count: unknown;
}

export class PostgresStorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PostgresStorageError';
  }
}

function extractSafePgErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && /^[A-Z0-9_]{1,32}$/i.test(code)) {
      return code;
    }
  }
  return 'UNKNOWN';
}

function isTransientPgError(err: unknown): boolean {
  const code = extractSafePgErrorCode(err);
  if (TRANSIENT_ERROR_CODES.has(code)) {
    return true;
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message?: unknown }).message ?? '').toLowerCase();
    return (
      msg.includes('connection terminated unexpectedly') ||
      msg.includes('connection timeout') ||
      msg.includes('timeout expired') ||
      msg.includes('econnreset')
    );
  }
  return false;
}

/**
 * Normalizes remote PostgreSQL connection strings to sslmode=verify-full when
 * sslmode is omitted or uses pg v8's deprecated require/prefer/verify-ca aliases,
 * preserving explicit sslmode=disable or loopback dev strings without leaking credentials.
 */
export function normalizePostgresConnectionString(rawConnectionString: string): string {
  const trimmed = rawConnectionString.trim();
  if (trimmed.length === 0) {
    throw new PostgresStorageError(
      'PostgreSQL connection configuration is missing a connection string.'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return trimmed;
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback = LOOPBACK_HOSTS.has(host);
  const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
  const useLibpqCompat = parsed.searchParams.get('uselibpqcompat')?.toLowerCase() === 'true';

  if (isLoopback) {
    return parsed.toString();
  }

  if (!useLibpqCompat && (!sslMode || WEAK_SSL_MODES.has(sslMode))) {
    parsed.searchParams.set('sslmode', 'verify-full');
  }

  return parsed.toString();
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function safeRollback(client: PgQueryClientLike): Promise<void> {
  try {
    await client.query('ROLLBACK');
  } catch {
    // Best-effort rollback on failed connections; preserve primary error status.
  }
}

function rowToServerRecord(row: PostgresGrowthRow): ServerGrowthRecord {
  const candidate = {
    id: row.id,
    childName: row.child_name,
    ageMonths: row.age_months,
    ageInputValue: row.age_input_value,
    ageInputUnit: row.age_input_unit,
    weightKg: row.weight_kg,
    heightCm: row.height_cm,
    language: row.language,
    inputMode: row.input_mode,
    rawTranscript: row.raw_transcript,
    confirmationMethod: row.confirmation_method,
    confirmationKeyword: row.confirmation_keyword ?? null,
    confirmedAt: row.confirmed_at,
    screeningFlag: row.screening_flag,
    screeningLabel: row.screening_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isDemoData: row.is_demo_data
  };

  const valid = validateSyncRecordPayload(candidate);
  if (!valid.ok) {
    throw new PostgresStorageError(
      'Persisted PostgreSQL record failed schema integrity validation.'
    );
  }

  if (parseStrictUtcMs(row.synced_at) === null) {
    throw new PostgresStorageError(
      'Persisted PostgreSQL record is missing a valid UTC Z syncedAt timestamp.'
    );
  }

  return {
    ...valid.value,
    syncedAt: row.synced_at as string
  };
}

function toUpsertParams(record: ServerGrowthRecord): unknown[] {
  const createdAtMs = parseStrictUtcMs(record.createdAt);
  const updatedAtMs = parseStrictUtcMs(record.updatedAt);
  if (createdAtMs === null || updatedAtMs === null) {
    throw new PostgresStorageError('Validated record timestamps could not be serialized cleanly.');
  }

  return [
    record.id.toLowerCase(),
    record.id,
    record.childName,
    record.ageMonths,
    record.ageInputValue,
    record.ageInputUnit,
    record.weightKg,
    record.heightCm,
    record.language,
    record.inputMode,
    record.rawTranscript,
    record.confirmationMethod,
    record.confirmationKeyword,
    record.confirmedAt,
    record.screeningFlag,
    record.screeningLabel,
    record.createdAt,
    record.updatedAt,
    record.syncedAt,
    createdAtMs,
    updatedAtMs,
    record.isDemoData
  ];
}

export function createPostgresRecordStore(options: PostgresStoreOptions = {}): GrowthRecordStore {
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_PG_RETRY_DELAY_MS);
  const maxTransientRetries = Math.max(
    0,
    Math.min(5, options.maxTransientRetries ?? DEFAULT_PG_MAX_TRANSIENT_RETRIES)
  );
  const maxPoolSize = Math.max(
    1,
    Math.min(20, options.maxPoolSize ?? DEFAULT_PG_MAX_POOL_SIZE)
  );

  let pool: PgPoolLike;
  if (options.pool) {
    pool = options.pool;
  } else {
    const rawUrl = options.connectionString ?? process.env.DATABASE_URL ?? '';
    const normalizedUrl = normalizePostgresConnectionString(rawUrl);
    pool = new Pool({
      connectionString: normalizedUrl,
      max: maxPoolSize,
      idleTimeoutMillis: options.idleTimeoutMs ?? DEFAULT_PG_IDLE_TIMEOUT_MS,
      connectionTimeoutMillis: options.connectionTimeoutMs ?? DEFAULT_PG_CONNECTION_TIMEOUT_MS,
      allowExitOnIdle: true
    });
  }

  pool.on?.('error', (err) => {
    console.error(`PostgreSQL pool client error (code: ${extractSafePgErrorCode(err)}).`);
  });

  let closed = false;
  let schemaReadyPromise: Promise<void> | null = null;

  async function runWithTransientRetry<T>(operation: () => Promise<T>): Promise<T> {
    let attempt = 0;
    while (true) {
      if (closed) {
        throw new PostgresStorageError('PostgreSQL storage pool has been closed.');
      }
      try {
        return await operation();
      } catch (err) {
        if (attempt >= maxTransientRetries || !isTransientPgError(err) || closed) {
          throw err;
        }
        attempt += 1;
        await sleep(retryDelayMs * attempt);
      }
    }
  }

  async function connectClientWithRetry(): Promise<PgQueryClientLike> {
    return runWithTransientRetry(() => pool.connect());
  }

  async function ensureSchemaReady(): Promise<void> {
    if (closed) {
      throw new PostgresStorageError('PostgreSQL storage pool has been closed.');
    }
    if (!schemaReadyPromise) {
      schemaReadyPromise = (async () => {
        const client = await connectClientWithRetry();
        try {
          await client.query('BEGIN');
          try {
            await client.query('SELECT pg_advisory_xact_lock($1, $2)', [
              SCHEMA_ADVISORY_LOCK_NS,
              SCHEMA_ADVISORY_LOCK_ID
            ]);
            await client.query(CREATE_TABLE_SQL);
            await client.query(CREATE_INDEX_SQL);
            await client.query('COMMIT');
          } catch (err) {
            await safeRollback(client);
            throw err;
          }
        } finally {
          client.release();
        }
      })().catch((err) => {
        schemaReadyPromise = null;
        throw err;
      });
    }
    return schemaReadyPromise;
  }

  async function getHealthSnapshot(): Promise<HealthPayload['storage']> {
    try {
      await ensureSchemaReady();
      const count = await runWithTransientRetry(async () => {
        const client = await pool.connect();
        try {
          const result = await client.query<HealthCountRow>(
            'SELECT COUNT(*)::int AS count FROM growth_records'
          );
          const rawCount = result.rows[0]?.count;
          const numericCount = typeof rawCount === 'number' ? rawCount : Number(rawCount);
          if (!Number.isInteger(numericCount) || numericCount < 0) {
            throw new PostgresStorageError('Invalid record count returned by PostgreSQL.');
          }
          return numericCount;
        } finally {
          client.release();
        }
      });

      return {
        type: 'postgres',
        ready: true,
        recordCount: count
      };
    } catch (err) {
      console.error(
        `PostgreSQL health probe failed cleanly (code: ${extractSafePgErrorCode(err)}).`
      );
      return {
        type: 'postgres',
        ready: false,
        recordCount: 0
      };
    }
  }

  async function listRecords(): Promise<ServerRecordsListResponse> {
    try {
      await ensureSchemaReady();
      const records = await runWithTransientRetry(async () => {
        const client = await pool.connect();
        try {
          const result = await client.query<PostgresGrowthRow>(
            `SELECT ${RECORD_COLUMNS} FROM growth_records ORDER BY created_at_ms DESC, id_key ASC`
          );
          return result.rows.map((row) => rowToServerRecord(row));
        } finally {
          client.release();
        }
      });

      return {
        count: records.length,
        records
      };
    } catch (err) {
      if (err instanceof PostgresStorageError) {
        throw err;
      }
      console.error(
        `PostgreSQL listRecords failed (code: ${extractSafePgErrorCode(err)}).`
      );
      throw new PostgresStorageError(
        'Server storage is unavailable or corrupted; unable to read records.'
      );
    }
  }

  async function syncBatch(requestBody: unknown): Promise<SyncBatchOutcome> {
    const envelopeCheck = validateSyncBatchEnvelope(requestBody);
    if (!envelopeCheck.ok) {
      return {
        kind: 'invalid_batch',
        statusCode: 400,
        message: envelopeCheck.message,
        details: envelopeCheck.details
      };
    }

    const { batchId, records: rawItems } = envelopeCheck.value;
    const serverTimestamp = new Date().toISOString();

    const nonRetryableFailures: SyncItemFailure[] = [];
    const validatedItems: Array<{ recordIndex: number; candidate: SyncRecordPayload }> = [];

    for (let recordIndex = 0; recordIndex < rawItems.length; recordIndex += 1) {
      const validation = validateSyncRecordPayload(rawItems[recordIndex]);
      if (!validation.ok) {
        nonRetryableFailures.push({
          recordIndex,
          id: validation.id,
          code: 'VALIDATION_ERROR',
          retryable: false,
          message: validation.error
        });
        continue;
      }
      validatedItems.push({ recordIndex, candidate: validation.value });
    }

    try {
      await ensureSchemaReady();
    } catch (err) {
      console.error(
        `PostgreSQL schema/connection failed before syncBatch (code: ${extractSafePgErrorCode(err)}).`
      );
      const preTxMsg = 'Server storage is unavailable; batch unacknowledged.';
      const failedOnConnect: SyncItemFailure[] = [
        ...nonRetryableFailures,
        ...validatedItems.map<SyncItemFailure>(({ recordIndex, candidate }) => ({
          recordIndex,
          id: candidate.id,
          code: 'INTERNAL_ERROR',
          retryable: true,
          message: preTxMsg
        }))
      ].sort((a, b) => a.recordIndex - b.recordIndex);

      return {
        kind: 'storage_error',
        statusCode: 500,
        body: {
          error: 'STORAGE_WRITE_ERROR',
          batchId,
          serverTimestamp,
          retryable: true,
          message: preTxMsg,
          failed: failedOnConnect
        }
      };
    }

    if (validatedItems.length === 0) {
      return {
        kind: 'ok',
        statusCode: 200,
        body: {
          batchId,
          serverTimestamp,
          synced: [],
          failed: nonRetryableFailures
        }
      };
    }

    let client: PgQueryClientLike;
    try {
      client = await connectClientWithRetry();
    } catch (err) {
      console.error(
        `PostgreSQL connection acquisition failed for syncBatch (code: ${extractSafePgErrorCode(err)}).`
      );
      const connectErrMsg = 'Server storage is unavailable; batch unacknowledged.';
      const failedOnConnect: SyncItemFailure[] = [
        ...nonRetryableFailures,
        ...validatedItems.map<SyncItemFailure>(({ recordIndex, candidate }) => ({
          recordIndex,
          id: candidate.id,
          code: 'INTERNAL_ERROR',
          retryable: true,
          message: connectErrMsg
        }))
      ].sort((a, b) => a.recordIndex - b.recordIndex);

      return {
        kind: 'storage_error',
        statusCode: 500,
        body: {
          error: 'STORAGE_WRITE_ERROR',
          batchId,
          serverTimestamp,
          retryable: true,
          message: connectErrMsg,
          failed: failedOnConnect
        }
      };
    }

    const synced: SyncItemSuccess[] = [];
    const validUnacknowledged: Array<{ recordIndex: number; id: string }> = [];
    const txFailures: SyncItemFailure[] = [...nonRetryableFailures];

    try {
      await client.query('BEGIN');

      // Acquire transaction-scoped advisory lock BEFORE reading or inserting rows so
      // simultaneous batches introducing previously non-existent UUIDs serialize cleanly.
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [
        SYNC_ADVISORY_LOCK_NS,
        SYNC_ADVISORY_LOCK_ID
      ]);

      const distinctKeys = Array.from(
        new Set(validatedItems.map(({ candidate }) => candidate.id.toLowerCase()))
      );

      const existingRes = await client.query<PostgresGrowthRow>(
        `SELECT ${RECORD_COLUMNS} FROM growth_records WHERE id_key = ANY($1::text[]) FOR UPDATE`,
        [distinctKeys]
      );

      const workingMap = new Map<string, ServerGrowthRecord>();
      for (const row of existingRes.rows) {
        const record = rowToServerRecord(row);
        workingMap.set(record.id.toLowerCase(), record);
      }

      const stagedMutations = new Map<string, ServerGrowthRecord>();

      for (const { recordIndex, candidate } of validatedItems) {
        const key = candidate.id.toLowerCase();
        const existing = workingMap.get(key);

        if (!existing) {
          const nextRecord: ServerGrowthRecord = {
            ...candidate,
            syncedAt: serverTimestamp
          };
          workingMap.set(key, nextRecord);
          stagedMutations.set(key, nextRecord);
          synced.push({ id: candidate.id, status: 'created' });
          validUnacknowledged.push({ recordIndex, id: candidate.id });
          continue;
        }

        const incomingUpdatedMs = parseStrictUtcMs(candidate.updatedAt);
        const existingUpdatedMs = parseStrictUtcMs(existing.updatedAt);
        if (incomingUpdatedMs === null || existingUpdatedMs === null) {
          txFailures.push({
            recordIndex,
            id: candidate.id,
            code: 'VALIDATION_ERROR',
            retryable: false,
            message: 'Invalid updatedAt timestamp during conflict comparison.'
          });
          continue;
        }

        if (incomingUpdatedMs > existingUpdatedMs) {
          const updatedRecord: ServerGrowthRecord = {
            ...candidate,
            syncedAt: serverTimestamp
          };
          workingMap.set(key, updatedRecord);
          stagedMutations.set(key, updatedRecord);
          synced.push({ id: candidate.id, status: 'updated' });
          validUnacknowledged.push({ recordIndex, id: candidate.id });
          continue;
        }

        if (incomingUpdatedMs < existingUpdatedMs) {
          txFailures.push({
            recordIndex,
            id: candidate.id,
            code: 'STALE_RECORD',
            retryable: false,
            message: `Incoming updatedAt (${candidate.updatedAt}) is older than stored server record (${existing.updatedAt}).`,
            serverUpdatedAt: existing.updatedAt
          });
          continue;
        }

        if (arePayloadsCanonicallyEqual(candidate, existing)) {
          synced.push({ id: candidate.id, status: 'duplicate' });
          validUnacknowledged.push({ recordIndex, id: candidate.id });
          continue;
        }

        txFailures.push({
          recordIndex,
          id: candidate.id,
          code: 'STALE_RECORD',
          retryable: false,
          message: `Incoming record at updatedAt (${candidate.updatedAt}) conflicts with existing canonical server payload.`,
          serverUpdatedAt: existing.updatedAt
        });
      }

      if (stagedMutations.size > 0) {
        for (const mutationRecord of stagedMutations.values()) {
          await client.query(UPSERT_RECORD_SQL, toUpsertParams(mutationRecord));
        }
        await options.onBeforeCommit?.();
      }

      await client.query('COMMIT');

      txFailures.sort((a, b) => a.recordIndex - b.recordIndex);

      return {
        kind: 'ok',
        statusCode: 200,
        body: {
          batchId,
          serverTimestamp,
          synced,
          failed: txFailures
        }
      };
    } catch (err) {
      await safeRollback(client);
      console.error(
        `PostgreSQL syncBatch transaction rolled back (code: ${extractSafePgErrorCode(err)}).`
      );

      const safeWriteMsg =
        'PostgreSQL storage transaction failed; batch unacknowledged.';
      const unacknowledgedSet = new Set(validUnacknowledged.map((v) => v.recordIndex));
      const allPendingReverted: SyncItemFailure[] = validatedItems
        .filter(({ recordIndex }) => {
          const alreadyRejectedInTx = txFailures.some((f) => f.recordIndex === recordIndex);
          return !alreadyRejectedInTx || unacknowledgedSet.has(recordIndex);
        })
        .map(({ recordIndex, candidate }) => ({
          recordIndex,
          id: candidate.id,
          code: 'INTERNAL_ERROR' as const,
          retryable: true,
          message: safeWriteMsg
        }));

      const combinedFailures = [...txFailures, ...allPendingReverted].sort(
        (a, b) => a.recordIndex - b.recordIndex
      );

      return {
        kind: 'storage_error',
        statusCode: 500,
        body: {
          error: 'STORAGE_WRITE_ERROR',
          batchId,
          serverTimestamp,
          retryable: true,
          message: safeWriteMsg,
          failed: combinedFailures
        }
      };
    } finally {
      client.release();
    }
  }

  async function close(): Promise<void> {
    if (closed) {
      return;
    }
    closed = true;
    schemaReadyPromise = null;
    await pool.end();
  }

  return {
    getHealthSnapshot,
    listRecords,
    syncBatch,
    close
  };
}
