import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  arePayloadsCanonicallyEqual,
  type HealthPayload,
  isPlainObject,
  parseStrictUtcMs,
  type ServerGrowthRecord,
  type ServerRecordsListResponse,
  type SyncItemFailure,
  type SyncItemSuccess,
  validateSyncBatchEnvelope,
  validateSyncRecordPayload
} from '../validation/syncValidation';
import type { GrowthRecordStore, SyncBatchOutcome } from './recordStore';

export type { SyncBatchOutcome };

export interface JsonStoreFsHooks {
  onBeforeMkdir?: (dirPath: string) => Promise<void> | void;
  onBeforeWriteTemp?: (tmpPath: string, content: string) => Promise<void> | void;
  onBeforeRename?: (tmpPath: string, targetPath: string) => Promise<void> | void;
}

export interface JsonStoreOptions {
  dataFilePath?: string;
  fsHooks?: JsonStoreFsHooks;
}

export interface JsonRecordStore extends GrowthRecordStore {
  readonly dataFilePath: string;
}

interface PersistedFileEnvelope {
  schemaVersion: 1;
  updatedAt: string;
  records: ServerGrowthRecord[];
}

export class StoreCorruptionError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'StoreCorruptionError';
  }
}

export function resolveDataFilePath(customPath?: string): string {
  const configured = customPath?.trim() || process.env.DATA_FILE_PATH?.trim();
  if (configured && configured.length > 0) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'data', 'synced-records.json');
}

function getErrCode(err: unknown): string | undefined {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

/**
 * Verifies an existing ancestor of a non-existent data file path is actually a directory,
 * without creating directories or writing files during read/health probes.
 */
async function assertParentChainCreatable(dirPath: string): Promise<void> {
  let current = path.resolve(dirPath);
  while (true) {
    try {
      const stat = await fs.stat(current);
      if (!stat.isDirectory()) {
        throw new StoreCorruptionError(
          `Data storage parent path "${current}" exists and is not a directory.`
        );
      }
      return;
    } catch (err) {
      const code = getErrCode(err);
      if (code === 'ENOENT') {
        const parent = path.dirname(current);
        if (parent === current) {
          return;
        }
        current = parent;
        continue;
      }
      if (code === 'ENOTDIR') {
        throw new StoreCorruptionError(
          `Data storage path ancestor "${current}" is blocked by a non-directory file.`,
          { cause: err }
        );
      }
      throw err;
    }
  }
}

function parsePersistedRecordsJson(rawText: string): Map<string, ServerGrowthRecord> {
  if (rawText.trim().length === 0) {
    throw new StoreCorruptionError(
      'Persisted JSON store file is empty or truncated; refusing to overwrite existing data.'
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new StoreCorruptionError('Persisted JSON store file contains invalid JSON.', {
      cause: err
    });
  }

  let rawRecords: unknown[];
  if (Array.isArray(parsed)) {
    rawRecords = parsed;
  } else if (
    isPlainObject(parsed) &&
    Array.isArray(parsed.records) &&
    (parsed.schemaVersion === undefined || parsed.schemaVersion === 1)
  ) {
    rawRecords = parsed.records;
  } else {
    throw new StoreCorruptionError(
      'Persisted JSON store file has unsupported root structure (expected array or { schemaVersion: 1, records: [...] }).'
    );
  }

  const map = new Map<string, ServerGrowthRecord>();
  for (let i = 0; i < rawRecords.length; i += 1) {
    const item = rawRecords[i];
    const valid = validateSyncRecordPayload(item);
    if (!valid.ok) {
      throw new StoreCorruptionError(
        `Persisted record at index ${i} failed schema validation: ${valid.error}`
      );
    }

    const syncedAt = (item as Record<string, unknown>).syncedAt;
    if (parseStrictUtcMs(syncedAt) === null) {
      throw new StoreCorruptionError(
        `Persisted record "${valid.value.id}" is missing a valid UTC Z syncedAt timestamp.`
      );
    }

    const normalizedKey = valid.value.id.toLowerCase();
    if (map.has(normalizedKey)) {
      throw new StoreCorruptionError(
        `Persisted JSON store contains duplicate record UUID "${valid.value.id}".`
      );
    }

    map.set(normalizedKey, {
      ...valid.value,
      syncedAt: syncedAt as string
    });
  }

  return map;
}

async function writeAtomicJson(
  targetPath: string,
  serializedJson: string,
  fsHooks?: JsonStoreFsHooks
): Promise<void> {
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(
    dir,
    `.${path.basename(targetPath)}.${process.pid}-${crypto.randomUUID()}.tmp`
  );

  let handle: fs.FileHandle | null = null;
  try {
    await fsHooks?.onBeforeMkdir?.(dir);
    await fs.mkdir(dir, { recursive: true });
    await fsHooks?.onBeforeWriteTemp?.(tmpPath, serializedJson);

    handle = await fs.open(tmpPath, 'w', 0o600);
    await handle.writeFile(serializedJson, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;

    await fsHooks?.onBeforeRename?.(tmpPath, targetPath);
    await fs.rename(tmpPath, targetPath);
  } catch (err) {
    if (handle) {
      try {
        await handle.close();
      } catch {
        // Best-effort handle release before removing temp file
      }
      handle = null;
    }
    try {
      await fs.rm(tmpPath, { force: true });
    } catch {
      // Best-effort temp cleanup; preserve original write error
    }
    throw err;
  }
}

export function createJsonRecordStore(options: JsonStoreOptions = {}): JsonRecordStore {
  const dataFilePath = resolveDataFilePath(options.dataFilePath);
  const fsHooks = options.fsHooks;

  let persistedRecords = new Map<string, ServerGrowthRecord>();
  let loadedFromDisk = false;
  let lastDiskSignature: { mtimeMs: number; size: number } | null = null;
  let writeQueue: Promise<void> = Promise.resolve();

  async function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
    const prev = writeQueue;
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    writeQueue = prev.then(
      () => next,
      () => next
    );

    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async function loadPersistedState(): Promise<Map<string, ServerGrowthRecord>> {
    let stat: Awaited<ReturnType<typeof fs.stat>> | null = null;
    try {
      stat = await fs.stat(dataFilePath);
    } catch (err) {
      if (getErrCode(err) === 'ENOENT') {
        await assertParentChainCreatable(path.dirname(dataFilePath));
        // If an external process deleted the previously loaded file, reflect disk emptiness cleanly
        persistedRecords = new Map<string, ServerGrowthRecord>();
        loadedFromDisk = true;
        lastDiskSignature = null;
        return persistedRecords;
      }
      throw err;
    }

    if (!stat.isFile()) {
      throw new StoreCorruptionError(
        `Configured DATA_FILE_PATH "${dataFilePath}" is not a regular file.`
      );
    }

    if (
      loadedFromDisk &&
      lastDiskSignature &&
      stat.mtimeMs === lastDiskSignature.mtimeMs &&
      stat.size === lastDiskSignature.size
    ) {
      return persistedRecords;
    }

    const rawText = await fs.readFile(dataFilePath, 'utf8');
    const parsedMap = parsePersistedRecordsJson(rawText);
    persistedRecords = parsedMap;
    loadedFromDisk = true;
    lastDiskSignature = { mtimeMs: stat.mtimeMs, size: stat.size };
    return persistedRecords;
  }

  async function getHealthSnapshot(): Promise<HealthPayload['storage']> {
    return withWriteLock(async () => {
      try {
        const map = await loadPersistedState();
        return {
          type: 'json-file',
          ready: true,
          recordCount: map.size
        };
      } catch {
        return {
          type: 'json-file',
          ready: false,
          recordCount: 0
        };
      }
    });
  }

  async function listRecords(): Promise<ServerRecordsListResponse> {
    return withWriteLock(async () => {
      const map = await loadPersistedState();
      const records = Array.from(map.values())
        .map((rec) => ({ ...rec }))
        .sort((a, b) => {
          const aCreated = parseStrictUtcMs(a.createdAt) ?? 0;
          const bCreated = parseStrictUtcMs(b.createdAt) ?? 0;
          return bCreated - aCreated;
        });
      return {
        count: records.length,
        records
      };
    });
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

    return withWriteLock(async () => {
      const serverTimestamp = new Date().toISOString();
      const synced: SyncItemSuccess[] = [];
      const nonRetryableFailures: SyncItemFailure[] = [];
      const validUnacknowledged: Array<{ recordIndex: number; id: string }> = [];

      let baseMap: Map<string, ServerGrowthRecord>;
      try {
        baseMap = await loadPersistedState();
      } catch (err) {
        console.error('Failed to load server JSON store before syncBatch:', err);
        const safeLoadMsg =
          err instanceof StoreCorruptionError
            ? 'Server storage is corrupted or invalid; batch unacknowledged.'
            : 'Server storage is unavailable; batch unacknowledged.';
        const failedOnLoad: SyncItemFailure[] = rawItems.map((item, recordIndex) => {
          const itemCheck = validateSyncRecordPayload(item);
          if (!itemCheck.ok) {
            return {
              recordIndex,
              id: itemCheck.id,
              code: 'VALIDATION_ERROR',
              retryable: false,
              message: itemCheck.error
            };
          }
          return {
            recordIndex,
            id: itemCheck.value.id,
            code: 'INTERNAL_ERROR',
            retryable: true,
            message: safeLoadMsg
          };
        });

        return {
          kind: 'storage_error',
          statusCode: 500,
          body: {
            error: 'STORAGE_WRITE_ERROR',
            batchId,
            serverTimestamp,
            retryable: true,
            message: safeLoadMsg,
            failed: failedOnLoad
          }
        };
      }

      // Clone persisted state before staging writes so any disk failure leaves memory untouched
      const workingMap = new Map<string, ServerGrowthRecord>(baseMap);
      let hasStoreMutations = false;

      for (let recordIndex = 0; recordIndex < rawItems.length; recordIndex += 1) {
        const item = rawItems[recordIndex];
        const validation = validateSyncRecordPayload(item);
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

        const candidate = validation.value;
        const key = candidate.id.toLowerCase();
        const existing = workingMap.get(key);

        if (!existing) {
          workingMap.set(key, {
            ...candidate,
            syncedAt: serverTimestamp
          });
          hasStoreMutations = true;
          synced.push({ id: candidate.id, status: 'created' });
          validUnacknowledged.push({ recordIndex, id: candidate.id });
          continue;
        }

        const incomingUpdatedMs = parseStrictUtcMs(candidate.updatedAt);
        const existingUpdatedMs = parseStrictUtcMs(existing.updatedAt);
        if (incomingUpdatedMs === null || existingUpdatedMs === null) {
          nonRetryableFailures.push({
            recordIndex,
            id: candidate.id,
            code: 'VALIDATION_ERROR',
            retryable: false,
            message: 'Invalid updatedAt timestamp during conflict comparison.'
          });
          continue;
        }

        if (incomingUpdatedMs > existingUpdatedMs) {
          workingMap.set(key, {
            ...candidate,
            syncedAt: serverTimestamp
          });
          hasStoreMutations = true;
          synced.push({ id: candidate.id, status: 'updated' });
          validUnacknowledged.push({ recordIndex, id: candidate.id });
          continue;
        }

        if (incomingUpdatedMs < existingUpdatedMs) {
          nonRetryableFailures.push({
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

        nonRetryableFailures.push({
          recordIndex,
          id: candidate.id,
          code: 'STALE_RECORD',
          retryable: false,
          message: `Incoming record at updatedAt (${candidate.updatedAt}) conflicts with existing canonical server payload.`,
          serverUpdatedAt: existing.updatedAt
        });
      }

      if (!hasStoreMutations) {
        return {
          kind: 'ok',
          statusCode: 200,
          body: {
            batchId,
            serverTimestamp,
            synced,
            failed: nonRetryableFailures
          }
        };
      }

      const envelopeToPersist: PersistedFileEnvelope = {
        schemaVersion: 1,
        updatedAt: serverTimestamp,
        records: Array.from(workingMap.values())
      };
      const serialized = `${JSON.stringify(envelopeToPersist, null, 2)}\n`;

      try {
        await writeAtomicJson(dataFilePath, serialized, fsHooks);
        persistedRecords = workingMap;
        loadedFromDisk = true;
        try {
          const committedStat = await fs.stat(dataFilePath);
          lastDiskSignature = {
            mtimeMs: committedStat.mtimeMs,
            size: committedStat.size
          };
        } catch {
          lastDiskSignature = null;
        }
      } catch (err) {
        console.error('Atomic JSON storage write failed:', err);

        // SPEC.md 5.3C: zero synced[] on atomic failure; all otherwise-valid items become retryable INTERNAL_ERROR
        const combinedFailures: SyncItemFailure[] = [
          ...nonRetryableFailures,
          ...validUnacknowledged.map<SyncItemFailure>(({ recordIndex, id }) => ({
            recordIndex,
            id,
            code: 'INTERNAL_ERROR',
            retryable: true,
            message: 'Atomic JSON storage write failed; batch unacknowledged.'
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
            message: 'Atomic JSON storage write failed; batch unacknowledged.',
            failed: combinedFailures
          }
        };
      }

      return {
        kind: 'ok',
        statusCode: 200,
        body: {
          batchId,
          serverTimestamp,
          synced,
          failed: nonRetryableFailures
        }
      };
    });
  }

  return {
    dataFilePath,
    getHealthSnapshot,
    listRecords,
    syncBatch
  };
}

let defaultStoreInstance: JsonRecordStore | null = null;

export function getDefaultJsonRecordStore(): JsonRecordStore {
  if (!defaultStoreInstance) {
    defaultStoreInstance = createJsonRecordStore();
  }
  return defaultStoreInstance;
}
