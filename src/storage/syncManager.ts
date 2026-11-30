import {
  isPlainObject,
  isValidUuidV4,
  parseStrictUtcMs,
  projectToSyncRecordPayload,
  SYNC_MAX_BATCH_RECORDS,
  validateSyncRecordPayload
} from '../../server/validation/syncValidation';
import type {
  ClientSyncRunSummary,
  GrowthRecord,
  QueueSyncCounts,
  StorageWriteErrorResponse,
  SyncBatchRequest,
  SyncFailureCode,
  SyncItemSuccess,
  SyncItemSuccessStatus,
  SyncRecordPayload
} from '../types/growth';
import { createDraftId } from '../utils/growthValidation';
import { getKaryaLoopDb, type KaryaLoopDB } from './db';

export const SYNC_ENDPOINT = '/api/sync';
export const SYNC_REQUEST_TIMEOUT_MS = 8000;
export const SYNC_WEB_LOCK_NAME = 'karyaloop_sync_queue';

export interface SyncLockLike {
  current: boolean;
}

export interface WebLockManagerLike {
  request<T>(
    name: string,
    options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean },
    callback: (lock: unknown | null) => Promise<T> | T
  ): Promise<T>;
}

export interface SyncRecoveryResult {
  executed: boolean;
  skipReason?: 'already_syncing' | 'locked_by_other_tab' | 'web_locks_unavailable';
  recoveredCount: number;
  recoveredIds: string[];
}

export interface SyncManagerOptions {
  db?: KaryaLoopDB;
  lockRef?: SyncLockLike;
  navigatorLocks?: WebLockManagerLike | null;
  fetchImpl?: typeof fetch;
  endpoint?: string;
  timeoutMs?: number;
  maxBatchSize?: number;
  excludedRecordIds?: ReadonlyArray<string> | ReadonlySet<string>;
  signal?: AbortSignal;
}

const VALID_SUCCESS_STATUSES = new Set<SyncItemSuccessStatus>([
  'created',
  'updated',
  'duplicate'
]);
const VALID_FAILURE_CODES = new Set<SyncFailureCode>([
  'VALIDATION_ERROR',
  'STALE_RECORD',
  'INTERNAL_ERROR'
]);

const SERVER_UPDATED_AT_NOTE_PATTERN = /\(serverUpdatedAt:\s*([^)]+)\)/;

// Shared module-level single-flight mutex prevents concurrent same-tab operations
// even when different callers supply separate or omitted lockRef instances.
let moduleSyncInFlight = false;

function normalizeExcludedIds(
  excluded?: ReadonlyArray<string> | ReadonlySet<string>
): Set<string> {
  const result = new Set<string>();
  if (!excluded) {
    return result;
  }
  for (const id of excluded) {
    if (typeof id === 'string') {
      const normalized = id.trim().toLowerCase();
      if (normalized.length > 0) {
        result.add(normalized);
      }
    }
  }
  return result;
}

function resolveWebLockManager(
  override?: WebLockManagerLike | null
): WebLockManagerLike | null {
  if (override !== undefined) {
    return override && typeof override.request === 'function' ? override : null;
  }
  if (typeof navigator !== 'undefined' && navigator.locks) {
    const locks = navigator.locks as unknown as WebLockManagerLike;
    if (typeof locks.request === 'function') {
      return locks;
    }
  }
  return null;
}

function isWebLockUnavailableError(err: unknown): boolean {
  if (err && typeof err === 'object' && 'name' in err) {
    const name = (err as { name?: unknown }).name;
    return (
      name === 'SecurityError' ||
      name === 'NotSupportedError' ||
      name === 'InvalidAccessError'
    );
  }
  return false;
}

async function runWithSyncMutex<T>(
  callerLockRef: SyncLockLike | undefined,
  navigatorLocksOverride: WebLockManagerLike | null | undefined,
  fn: (context: { crossTabLockAcquired: boolean }) => Promise<T>
): Promise<
  | { skipped: true; reason: 'already_syncing' | 'locked_by_other_tab' }
  | { skipped: false; value: T }
> {
  if (moduleSyncInFlight || callerLockRef?.current) {
    return { skipped: true, reason: 'already_syncing' };
  }

  moduleSyncInFlight = true;
  if (callerLockRef) {
    callerLockRef.current = true;
  }

  try {
    const webLocks = resolveWebLockManager(navigatorLocksOverride);
    if (!webLocks) {
      const value = await fn({ crossTabLockAcquired: false });
      return { skipped: false, value };
    }

    try {
      const lockOutcome = await webLocks.request(
        SYNC_WEB_LOCK_NAME,
        { mode: 'exclusive', ifAvailable: true },
        async (lock) => {
          if (!lock) {
            return { lockedByOtherTab: true as const };
          }
          const value = await fn({ crossTabLockAcquired: true });
          return { lockedByOtherTab: false as const, value };
        }
      );

      if (lockOutcome.lockedByOtherTab) {
        return { skipped: true, reason: 'locked_by_other_tab' };
      }
      return { skipped: false, value: lockOutcome.value };
    } catch (err) {
      if (isWebLockUnavailableError(err)) {
        const value = await fn({ crossTabLockAcquired: false });
        return { skipped: false, value };
      }
      throw err;
    }
  } finally {
    moduleSyncInFlight = false;
    if (callerLockRef) {
      callerLockRef.current = false;
    }
  }
}

export function isRecordEligibleForSync(
  record: GrowthRecord,
  excludedIds?: ReadonlySet<string>
): boolean {
  if (excludedIds && excludedIds.has(record.id.toLowerCase())) {
    return false;
  }
  return (
    record.syncStatus === 'pending_sync' ||
    (record.syncStatus === 'sync_failed' && record.syncRetryable === true)
  );
}

export function computeQueueSyncCounts(
  records: readonly GrowthRecord[]
): QueueSyncCounts {
  let pendingSync = 0;
  let syncing = 0;
  let synced = 0;
  let syncFailed = 0;
  let retryableFailed = 0;
  let nonRetryableFailed = 0;

  for (const rec of records) {
    switch (rec.syncStatus) {
      case 'pending_sync':
        pendingSync += 1;
        break;
      case 'syncing':
        syncing += 1;
        break;
      case 'synced':
        synced += 1;
        break;
      case 'sync_failed':
        syncFailed += 1;
        if (rec.syncRetryable) {
          retryableFailed += 1;
        } else {
          nonRetryableFailed += 1;
        }
        break;
      default: {
        const exhaustive: never = rec.syncStatus;
        throw new Error(`Unsupported syncStatus: ${String(exhaustive)}`);
      }
    }
  }

  return {
    total: records.length,
    pendingSync,
    syncing,
    synced,
    syncFailed,
    retryableFailed,
    nonRetryableFailed
  };
}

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

async function resetOrphanedSyncingRecordsTx(
  db: KaryaLoopDB,
  excludedSet: ReadonlySet<string>
): Promise<string[]> {
  return db.transaction('rw', db.records, async () => {
    const stuckRows = await db.records.where('syncStatus').equals('syncing').toArray();
    const recoveredIds: string[] = [];

    for (const row of stuckRows) {
      if (excludedSet.has(row.id.toLowerCase())) {
        continue;
      }
      const live = await db.records.get(row.id);
      if (!live || live.syncStatus !== 'syncing') {
        continue;
      }
      await db.records.put({
        ...live,
        syncStatus: 'pending_sync',
        syncRetryable: true
      });
      recoveredIds.push(live.id);
    }

    return recoveredIds;
  });
}

/**
 * Recovers orphaned 'syncing' records after a browser crash/reload ONLY when cross-tab
 * exclusive Web Lock ownership is acquired. When Web Locks are unavailable, skips recovery.
 */
export async function recoverInterruptedSyncingRecords(
  options: SyncManagerOptions = {}
): Promise<SyncRecoveryResult> {
  const db = options.db ?? getKaryaLoopDb();
  const excludedSet = normalizeExcludedIds(options.excludedRecordIds);

  const lockResult = await runWithSyncMutex(
    options.lockRef,
    options.navigatorLocks,
    async ({ crossTabLockAcquired }) => {
      if (!crossTabLockAcquired) {
        return {
          executed: false,
          skipReason: 'web_locks_unavailable' as const,
          recoveredCount: 0,
          recoveredIds: []
        };
      }

      const recoveredIds = await resetOrphanedSyncingRecordsTx(db, excludedSet);
      return {
        executed: true,
        recoveredCount: recoveredIds.length,
        recoveredIds
      };
    }
  );

  if (lockResult.skipped) {
    return {
      executed: false,
      skipReason: lockResult.reason,
      recoveredCount: 0,
      recoveredIds: []
    };
  }

  return lockResult.value;
}

function compareQueueOrder(a: GrowthRecord, b: GrowthRecord): number {
  const aMs = parseStrictUtcMs(a.createdAt) ?? 0;
  const bMs = parseStrictUtcMs(b.createdAt) ?? 0;
  if (aMs !== bMs) {
    return aMs - bMs;
  }
  return a.id.localeCompare(b.id);
}

interface ValidatedBatchResult {
  validCandidates: GrowthRecord[];
  quarantinedCount: number;
}

async function collectAndQuarantineEligibleRecords(
  db: KaryaLoopDB,
  excludedSet: ReadonlySet<string>
): Promise<ValidatedBatchResult> {
  // Query via syncStatus index rather than boolean keys for cross-browser IndexedDB portability
  const candidates = await db.records
    .where('syncStatus')
    .anyOf(['pending_sync', 'sync_failed'])
    .toArray();

  const eligible = candidates
    .filter((rec) => isRecordEligibleForSync(rec, excludedSet))
    .sort(compareQueueOrder);

  const validCandidates: GrowthRecord[] = [];
  const quarantineSnapshots: Array<{ snapshot: GrowthRecord; reason: string }> = [];

  for (const candidate of eligible) {
    if (candidate.isDemoData !== true) {
      quarantineSnapshots.push({
        snapshot: candidate,
        reason: 'Only synthetic demo records (isDemoData: true) may be synced.'
      });
      continue;
    }

    const payloadCheck = validateSyncRecordPayload(projectToSyncRecordPayload(candidate));
    if (!payloadCheck.ok) {
      quarantineSnapshots.push({
        snapshot: candidate,
        reason: payloadCheck.error
      });
      continue;
    }

    validCandidates.push(candidate);
  }

  let quarantinedCount = 0;
  if (quarantineSnapshots.length > 0) {
    quarantinedCount = await db.transaction('rw', db.records, async () => {
      let applied = 0;
      for (const { snapshot, reason } of quarantineSnapshots) {
        if (excludedSet.has(snapshot.id.toLowerCase())) {
          continue;
        }
        const live = await db.records.get(snapshot.id);
        if (!live) {
          continue;
        }
        if (
          live.updatedAt !== snapshot.updatedAt ||
          live.syncStatus !== snapshot.syncStatus ||
          !isRecordEligibleForSync(live, excludedSet)
        ) {
          continue;
        }

        const liveCheck =
          live.isDemoData === true
            ? validateSyncRecordPayload(projectToSyncRecordPayload(live))
            : { ok: false as const, error: reason };
        if (liveCheck.ok) {
          continue;
        }

        await db.records.put({
          ...live,
          syncStatus: 'sync_failed',
          lastSyncFailureCode: 'VALIDATION_ERROR',
          syncRetryable: false,
          lastSyncError: liveCheck.error
        });
        applied += 1;
      }
      return applied;
    });
  }

  return { validCandidates, quarantinedCount };
}

async function markChunkSyncingTx(
  db: KaryaLoopDB,
  chunk: readonly GrowthRecord[],
  excludedSet: ReadonlySet<string>
): Promise<GrowthRecord[]> {
  return db.transaction('rw', db.records, async () => {
    const sentRecords: GrowthRecord[] = [];

    for (const candidate of chunk) {
      if (excludedSet.has(candidate.id.toLowerCase())) {
        continue;
      }
      const live = await db.records.get(candidate.id);
      if (!live) {
        continue;
      }
      if (
        live.updatedAt !== candidate.updatedAt ||
        !isRecordEligibleForSync(live, excludedSet)
      ) {
        continue;
      }
      if (live.isDemoData !== true) {
        continue;
      }

      const payloadCheck = validateSyncRecordPayload(projectToSyncRecordPayload(live));
      if (!payloadCheck.ok) {
        continue;
      }

      const marked: GrowthRecord = {
        ...live,
        syncStatus: 'syncing'
      };
      await db.records.put(marked);
      sentRecords.push(marked);
    }

    return sentRecords;
  });
}

interface ParsedFailureEntry {
  targetId: string;
  code: SyncFailureCode;
  retryable: boolean;
  message: string;
}

function validateFailureEntries(
  rawFailed: unknown[],
  sentRecords: readonly GrowthRecord[],
  disallowedIds?: ReadonlySet<string>
): ParsedFailureEntry[] | null {
  const seenIndices = new Set<number>();
  const seenTargetLowerIds = new Set<string>();
  const parsed: ParsedFailureEntry[] = [];

  for (const item of rawFailed) {
    if (!isPlainObject(item)) {
      return null;
    }

    const recordIndex = item.recordIndex;
    if (
      typeof recordIndex !== 'number' ||
      !Number.isInteger(recordIndex) ||
      recordIndex < 0 ||
      recordIndex >= sentRecords.length ||
      seenIndices.has(recordIndex)
    ) {
      return null;
    }
    seenIndices.add(recordIndex);

    const targetRecord = sentRecords[recordIndex];
    const expectedLowerId = targetRecord.id.toLowerCase();

    if (item.id !== null) {
      if (typeof item.id !== 'string' || !isValidUuidV4(item.id)) {
        return null;
      }
      if (item.id.toLowerCase() !== expectedLowerId) {
        return null;
      }
    }

    if (seenTargetLowerIds.has(expectedLowerId)) {
      return null;
    }
    if (disallowedIds && disallowedIds.has(expectedLowerId)) {
      return null;
    }
    seenTargetLowerIds.add(expectedLowerId);

    if (
      typeof item.code !== 'string' ||
      !VALID_FAILURE_CODES.has(item.code as SyncFailureCode)
    ) {
      return null;
    }

    if (typeof item.retryable !== 'boolean') {
      return null;
    }

    if (typeof item.message !== 'string' || item.message.trim().length === 0) {
      return null;
    }

    if (item.serverUpdatedAt !== undefined && parseStrictUtcMs(item.serverUpdatedAt) === null) {
      return null;
    }

    const code = item.code as SyncFailureCode;
    const effectiveRetryable =
      code === 'VALIDATION_ERROR' || code === 'STALE_RECORD' ? false : item.retryable;

    const baseMessage = item.message.trim();
    const decoratedMessage =
      code === 'STALE_RECORD' &&
      typeof item.serverUpdatedAt === 'string' &&
      !baseMessage.includes(`serverUpdatedAt:`)
        ? `${baseMessage} (serverUpdatedAt: ${item.serverUpdatedAt})`
        : baseMessage;

    parsed.push({
      targetId: targetRecord.id,
      code,
      retryable: effectiveRetryable,
      message: decoratedMessage
    });
  }

  return parsed;
}

interface Strict200ParseResult {
  serverTimestamp: string;
  ackedLowerIds: Set<string>;
  failuresByLowerId: Map<string, ParsedFailureEntry>;
}

function parseStrict200BatchResponse(
  rawJson: unknown,
  expectedBatchId: string,
  sentRecords: readonly GrowthRecord[]
): Strict200ParseResult | null {
  if (!isPlainObject(rawJson)) {
    return null;
  }

  if (
    !isValidUuidV4(rawJson.batchId) ||
    rawJson.batchId.toLowerCase() !== expectedBatchId.toLowerCase()
  ) {
    return null;
  }

  if (
    typeof rawJson.serverTimestamp !== 'string' ||
    parseStrictUtcMs(rawJson.serverTimestamp) === null
  ) {
    return null;
  }

  if (!Array.isArray(rawJson.synced) || !Array.isArray(rawJson.failed)) {
    return null;
  }

  const sentLowerIds = new Set(sentRecords.map((rec) => rec.id.toLowerCase()));
  const ackedLowerIds = new Set<string>();

  for (const entry of rawJson.synced as unknown[]) {
    if (!isPlainObject(entry)) {
      return null;
    }
    const typedEntry = entry as Partial<SyncItemSuccess>;
    if (!isValidUuidV4(typedEntry.id)) {
      return null;
    }
    const lowerId = typedEntry.id.toLowerCase();
    if (!sentLowerIds.has(lowerId) || ackedLowerIds.has(lowerId)) {
      return null;
    }
    if (
      typeof typedEntry.status !== 'string' ||
      !VALID_SUCCESS_STATUSES.has(typedEntry.status)
    ) {
      return null;
    }
    ackedLowerIds.add(lowerId);
  }

  const validatedFailures = validateFailureEntries(
    rawJson.failed,
    sentRecords,
    ackedLowerIds
  );
  if (!validatedFailures) {
    return null;
  }

  const failuresByLowerId = new Map<string, ParsedFailureEntry>();
  for (const failure of validatedFailures) {
    failuresByLowerId.set(failure.targetId.toLowerCase(), failure);
  }

  return {
    serverTimestamp: rawJson.serverTimestamp,
    ackedLowerIds,
    failuresByLowerId
  };
}

function parseStrict500StorageWriteError(
  rawJson: unknown,
  expectedBatchId: string,
  sentRecords: readonly GrowthRecord[]
): { message: string; failuresByLowerId: Map<string, ParsedFailureEntry> } | null {
  if (!isPlainObject(rawJson)) {
    return null;
  }

  const candidate = rawJson as Partial<StorageWriteErrorResponse> & {
    synced?: unknown;
  };
  if (candidate.error !== 'STORAGE_WRITE_ERROR') {
    return null;
  }
  if (candidate.synced !== undefined) {
    return null;
  }
  if (
    !isValidUuidV4(candidate.batchId) ||
    candidate.batchId.toLowerCase() !== expectedBatchId.toLowerCase()
  ) {
    return null;
  }
  if (parseStrictUtcMs(candidate.serverTimestamp) === null) {
    return null;
  }
  if (candidate.retryable !== true) {
    return null;
  }
  if (typeof candidate.message !== 'string' || candidate.message.trim().length === 0) {
    return null;
  }
  if (!Array.isArray(candidate.failed)) {
    return null;
  }

  const validatedFailures = validateFailureEntries(candidate.failed, sentRecords);
  if (!validatedFailures) {
    return null;
  }

  const failuresByLowerId = new Map<string, ParsedFailureEntry>();
  for (const failure of validatedFailures) {
    failuresByLowerId.set(failure.targetId.toLowerCase(), failure);
  }

  return {
    message: candidate.message.trim(),
    failuresByLowerId
  };
}

type ChunkReconciliationPlan =
  | {
      kind: 'reconcile_200';
      parsed: Strict200ParseResult;
    }
  | {
      kind: 'reconcile_failures';
      failuresByLowerId: Map<string, ParsedFailureEntry>;
      defaultTransientError?: string;
    }
  | {
      kind: 'restore_pending';
      diagnosticMessage: string;
    };

async function applyChunkReconciliationTx(
  db: KaryaLoopDB,
  sentRecords: readonly GrowthRecord[],
  plan: ChunkReconciliationPlan,
  excludedSet: ReadonlySet<string>
): Promise<{
  syncedCount: number;
  failedCount: number;
  nonRetryableFailedCount: number;
  retryableFailedCount: number;
}> {
  return db.transaction('rw', db.records, async () => {
    let syncedCount = 0;
    let failedCount = 0;
    let nonRetryableFailedCount = 0;
    let retryableFailedCount = 0;

    for (const sent of sentRecords) {
      const lowerId = sent.id.toLowerCase();
      if (excludedSet.has(lowerId)) {
        continue;
      }

      const live = await db.records.get(sent.id);
      if (!live) {
        continue;
      }

      // Monotonic guard: never downgrade synced records and never clobber newer local edits
      if (live.syncStatus === 'synced') {
        continue;
      }
      if (live.updatedAt !== sent.updatedAt) {
        continue;
      }

      if (plan.kind === 'reconcile_200') {
        if (plan.parsed.ackedLowerIds.has(lowerId)) {
          await db.records.put({
            ...live,
            syncStatus: 'synced',
            syncedAt: plan.parsed.serverTimestamp,
            lastSyncError: null,
            lastSyncFailureCode: null,
            syncRetryable: true
          });
          syncedCount += 1;
          continue;
        }

        const failure = plan.parsed.failuresByLowerId.get(lowerId);
        if (failure) {
          if (
            live.syncStatus !== 'syncing' &&
            live.syncStatus !== 'pending_sync' &&
            !(live.syncStatus === 'sync_failed' && live.syncRetryable === true)
          ) {
            continue;
          }
          await db.records.put({
            ...live,
            syncStatus: 'sync_failed',
            retryCount: live.retryCount + 1,
            lastSyncError: failure.message,
            lastSyncFailureCode: failure.code,
            syncRetryable: failure.retryable
          });
          failedCount += 1;
          if (failure.retryable) {
            retryableFailedCount += 1;
          } else {
            nonRetryableFailedCount += 1;
          }
          continue;
        }

        // Omitted from both synced[] and failed[]: no trustworthy per-record outcome -> restore cleanly
        if (live.syncStatus === 'syncing') {
          await db.records.put({
            ...live,
            syncStatus: 'pending_sync',
            syncRetryable: true,
            lastSyncError: null,
            lastSyncFailureCode: null
          });
        }
        continue;
      }

      if (plan.kind === 'restore_pending') {
        if (live.syncStatus === 'syncing') {
          await db.records.put({
            ...live,
            syncStatus: 'pending_sync',
            syncRetryable: true,
            lastSyncError: null,
            lastSyncFailureCode: null
          });
        }
        continue;
      }

      // plan.kind === 'reconcile_failures'
      const failure = plan.failuresByLowerId.get(lowerId);
      if (!failure) {
        if (!plan.defaultTransientError) {
          // Omitted from 500 STORAGE_WRITE_ERROR failed[]: no per-record failure -> restore cleanly
          if (live.syncStatus === 'syncing') {
            await db.records.put({
              ...live,
              syncStatus: 'pending_sync',
              syncRetryable: true,
              lastSyncError: null,
              lastSyncFailureCode: null
            });
          }
          continue;
        }

        if (
          live.syncStatus !== 'syncing' &&
          live.syncStatus !== 'pending_sync' &&
          !(live.syncStatus === 'sync_failed' && live.syncRetryable === true)
        ) {
          continue;
        }

        await db.records.put({
          ...live,
          syncStatus: 'sync_failed',
          retryCount: live.retryCount + 1,
          lastSyncError: plan.defaultTransientError,
          lastSyncFailureCode: 'INTERNAL_ERROR',
          syncRetryable: true
        });
        failedCount += 1;
        retryableFailedCount += 1;
        continue;
      }

      if (
        live.syncStatus !== 'syncing' &&
        live.syncStatus !== 'pending_sync' &&
        !(live.syncStatus === 'sync_failed' && live.syncRetryable === true)
      ) {
        continue;
      }

      await db.records.put({
        ...live,
        syncStatus: 'sync_failed',
        retryCount: live.retryCount + 1,
        lastSyncError: failure.message,
        lastSyncFailureCode: failure.code,
        syncRetryable: failure.retryable
      });
      failedCount += 1;
      if (failure.retryable) {
        retryableFailedCount += 1;
      } else {
        nonRetryableFailedCount += 1;
      }
    }

    return {
      syncedCount,
      failedCount,
      nonRetryableFailedCount,
      retryableFailedCount
    };
  });
}

function readServerMessage(rawJson: unknown): string | null {
  if (!isPlainObject(rawJson)) {
    return null;
  }
  if (typeof rawJson.message === 'string' && rawJson.message.trim().length > 0) {
    return rawJson.message.trim();
  }
  return null;
}

async function sendBatchRequest(
  fetchFn: typeof fetch,
  endpoint: string,
  requestBody: SyncBatchRequest,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<
  | { ok: true; status: number; rawJson: unknown; jsonParseFailed: boolean }
  | { ok: false; timedOut: boolean; abortedExternally: boolean; errorMessage: string }
> {
  if (externalSignal?.aborted) {
    return {
      ok: false,
      timedOut: false,
      abortedExternally: true,
      errorMessage: 'Sync request was cancelled before transmission.'
    };
  }

  const controller = new AbortController();
  let timedOut = false;
  let abortedExternally = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    abortedExternally = true;
    controller.abort();
  };
  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
      cache: 'no-store'
    });

    let rawJson: unknown = null;
    let jsonParseFailed = false;
    try {
      rawJson = await response.json();
    } catch {
      jsonParseFailed = true;
    }

    return {
      ok: true,
      status: response.status,
      rawJson,
      jsonParseFailed
    };
  } catch (err) {
    if (timedOut) {
      return {
        ok: false,
        timedOut: true,
        abortedExternally: false,
        errorMessage: `Sync request timed out after ${timeoutMs}ms.`
      };
    }
    if (abortedExternally) {
      return {
        ok: false,
        timedOut: false,
        abortedExternally: true,
        errorMessage: 'Sync request was cancelled.'
      };
    }
    const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
    return {
      ok: false,
      timedOut: false,
      abortedExternally: false,
      errorMessage: `Network error reaching sync server${detail}. Records stay saved locally.`
    };
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Synchronizes eligible locally persisted records to POST /api/sync in <= 100-record batches.
 * Never deletes local records and preserves monotonic transactional reconciliation.
 */
export async function syncPendingRecords(
  options: SyncManagerOptions = {}
): Promise<ClientSyncRunSummary> {
  const db = options.db ?? getKaryaLoopDb();
  const excludedSet = normalizeExcludedIds(options.excludedRecordIds);
  const endpoint = options.endpoint ?? SYNC_ENDPOINT;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : SYNC_REQUEST_TIMEOUT_MS;
  const maxBatchSize =
    typeof options.maxBatchSize === 'number' && Number.isInteger(options.maxBatchSize)
      ? Math.max(1, Math.min(SYNC_MAX_BATCH_RECORDS, options.maxBatchSize))
      : SYNC_MAX_BATCH_RECORDS;

  const fetchFn =
    options.fetchImpl ??
    (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

  const lockResult = await runWithSyncMutex(
    options.lockRef,
    options.navigatorLocks,
    async ({ crossTabLockAcquired }): Promise<ClientSyncRunSummary> => {
      if (crossTabLockAcquired) {
        await resetOrphanedSyncingRecordsTx(db, excludedSet);
      }

      const { validCandidates, quarantinedCount } =
        await collectAndQuarantineEligibleRecords(db, excludedSet);

      if (validCandidates.length === 0) {
        return {
          executed: true,
          skipReason: 'no_eligible_records',
          attemptedCount: 0,
          syncedCount: 0,
          failedCount: quarantinedCount,
          nonRetryableFailedCount: quarantinedCount,
          retryableFailedCount: 0,
          errorMessage:
            quarantinedCount > 0
              ? `${quarantinedCount} invalid local record(s) were quarantined as non-retryable.`
              : null,
          completedAt: new Date().toISOString()
        };
      }

      if (!fetchFn) {
        return {
          executed: false,
          attemptedCount: 0,
          syncedCount: 0,
          failedCount: quarantinedCount,
          nonRetryableFailedCount: quarantinedCount,
          retryableFailedCount: 0,
          errorMessage: 'Fetch API is unavailable for sync requests.',
          completedAt: new Date().toISOString()
        };
      }

      let attemptedCount = 0;
      let syncedCount = 0;
      let failedCount = quarantinedCount;
      let nonRetryableFailedCount = quarantinedCount;
      let retryableFailedCount = 0;
      let runErrorMessage: string | null = null;

      for (let offset = 0; offset < validCandidates.length; offset += maxBatchSize) {
        if (options.signal?.aborted) {
          break;
        }

        const chunk = validCandidates.slice(offset, offset + maxBatchSize);
        const sentRecords = await markChunkSyncingTx(db, chunk, excludedSet);
        if (sentRecords.length === 0) {
          continue;
        }

        attemptedCount += sentRecords.length;
        const batchId = createDraftId();
        const requestBody: SyncBatchRequest = {
          batchId,
          clientTimestamp: new Date().toISOString(),
          records: sentRecords.map((rec): SyncRecordPayload => projectToSyncRecordPayload(rec))
        };

        const transportResult = await sendBatchRequest(
          fetchFn,
          endpoint,
          requestBody,
          timeoutMs,
          options.signal
        );

        let plan: ChunkReconciliationPlan;
        let stopRemainingChunks = false;

        if (!transportResult.ok) {
          if (transportResult.abortedExternally) {
            plan = {
              kind: 'restore_pending',
              diagnosticMessage: transportResult.errorMessage
            };
          } else {
            plan = {
              kind: 'reconcile_failures',
              failuresByLowerId: new Map(),
              defaultTransientError: transportResult.errorMessage
            };
          }
          runErrorMessage = transportResult.errorMessage;
          stopRemainingChunks = true;
        } else if (transportResult.status === 200) {
          if (transportResult.jsonParseFailed) {
            runErrorMessage = 'Sync server returned invalid JSON with HTTP 200.';
            plan = {
              kind: 'restore_pending',
              diagnosticMessage: runErrorMessage
            };
            stopRemainingChunks = true;
          } else {
            const parsed200 = parseStrict200BatchResponse(
              transportResult.rawJson,
              batchId,
              sentRecords
            );
            if (!parsed200) {
              runErrorMessage =
                'Sync server returned a malformed or mismatched acknowledgement payload.';
              plan = {
                kind: 'restore_pending',
                diagnosticMessage: runErrorMessage
              };
              stopRemainingChunks = true;
            } else {
              plan = {
                kind: 'reconcile_200',
                parsed: parsed200
              };
            }
          }
        } else if (
          transportResult.status === 400 ||
          transportResult.status === 413 ||
          transportResult.status === 415
        ) {
          const serverDetail = readServerMessage(transportResult.rawJson);
          runErrorMessage =
            transportResult.status === 413
              ? serverDetail ?? 'Sync batch exceeds the 2 MB server payload limit.'
              : transportResult.status === 415
                ? serverDetail ?? 'Sync request media type or encoding was rejected.'
                : serverDetail ?? 'Sync batch envelope was rejected (HTTP 400 INVALID_BATCH).';
          plan = {
            kind: 'restore_pending',
            diagnosticMessage: runErrorMessage
          };
          stopRemainingChunks = true;
        } else if (
          transportResult.status === 500 &&
          !transportResult.jsonParseFailed &&
          isPlainObject(transportResult.rawJson) &&
          transportResult.rawJson.error === 'STORAGE_WRITE_ERROR'
        ) {
          const parsed500 = parseStrict500StorageWriteError(
            transportResult.rawJson,
            batchId,
            sentRecords
          );
          if (!parsed500) {
            runErrorMessage =
              'Sync server returned malformed STORAGE_WRITE_ERROR payload; rows restored to pending.';
            plan = {
              kind: 'restore_pending',
              diagnosticMessage: runErrorMessage
            };
          } else {
            runErrorMessage = parsed500.message;
            plan = {
              kind: 'reconcile_failures',
              failuresByLowerId: parsed500.failuresByLowerId
            };
          }
          stopRemainingChunks = true;
        } else if (transportResult.status >= 500) {
          const serverDetail = readServerMessage(transportResult.rawJson);
          runErrorMessage =
            serverDetail ??
            `Sync server returned HTTP ${transportResult.status}; pending records preserved locally.`;
          plan = {
            kind: 'reconcile_failures',
            failuresByLowerId: new Map(),
            defaultTransientError: runErrorMessage
          };
          stopRemainingChunks = true;
        } else {
          const serverDetail = readServerMessage(transportResult.rawJson);
          runErrorMessage =
            serverDetail ??
            `Unexpected HTTP ${transportResult.status} from sync server; pending records preserved.`;
          plan = {
            kind: 'restore_pending',
            diagnosticMessage: runErrorMessage
          };
          stopRemainingChunks = true;
        }

        const counts = await applyChunkReconciliationTx(
          db,
          sentRecords,
          plan,
          excludedSet
        );
        syncedCount += counts.syncedCount;
        failedCount += counts.failedCount;
        nonRetryableFailedCount += counts.nonRetryableFailedCount;
        retryableFailedCount += counts.retryableFailedCount;

        if (stopRemainingChunks) {
          break;
        }
      }

      return {
        executed: true,
        attemptedCount,
        syncedCount,
        failedCount,
        nonRetryableFailedCount,
        retryableFailedCount,
        errorMessage: runErrorMessage,
        completedAt: new Date().toISOString()
      };
    }
  );

  if (lockResult.skipped) {
    return {
      executed: false,
      skipReason: lockResult.reason,
      attemptedCount: 0,
      syncedCount: 0,
      failedCount: 0,
      nonRetryableFailedCount: 0,
      retryableFailedCount: 0,
      errorMessage: null,
      completedAt: new Date().toISOString()
    };
  }

  return lockResult.value;
}
