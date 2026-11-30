import type {
  HealthPayload,
  ServerRecordsListResponse,
  StorageWriteErrorResponse,
  SyncBatchResponse
} from '../validation/syncValidation';
import { getDefaultJsonRecordStore } from './jsonStore';
import { createPostgresRecordStore } from './postgresStore';

export type StoreBackendKind = 'json-file' | 'postgres';

export type SyncBatchOutcome =
  | { kind: 'invalid_batch'; statusCode: 400; message: string; details: string[] }
  | { kind: 'ok'; statusCode: 200; body: SyncBatchResponse }
  | { kind: 'storage_error'; statusCode: 500; body: StorageWriteErrorResponse };

/**
 * Backend persistence contract shared by JSON-file (local/Docker default) and PostgreSQL adapters.
 */
export interface GrowthRecordStore {
  readonly dataFilePath?: string;
  getHealthSnapshot: () => Promise<HealthPayload['storage']>;
  listRecords: () => Promise<ServerRecordsListResponse>;
  syncBatch: (requestBody: unknown) => Promise<SyncBatchOutcome>;
  close?: () => Promise<void>;
}

/**
 * Selects PostgreSQL when a non-empty DATABASE_URL is configured; defaults to JSON-file storage.
 */
export function resolveStoreBackendKind(env: NodeJS.ProcessEnv = process.env): StoreBackendKind {
  const databaseUrl = env.DATABASE_URL?.trim();
  return databaseUrl && databaseUrl.length > 0 ? 'postgres' : 'json-file';
}

let defaultPostgresCache: { url: string; store: GrowthRecordStore } | null = null;

/**
 * Returns the shared process-level record store matching current environment configuration.
 * Never makes PostgreSQL mandatory: absent or blank DATABASE_URL preserves M6 jsonStore defaults.
 */
export function getDefaultRecordStore(env: NodeJS.ProcessEnv = process.env): GrowthRecordStore {
  const backendKind = resolveStoreBackendKind(env);
  if (backendKind === 'json-file') {
    return getDefaultJsonRecordStore();
  }

  const databaseUrl = env.DATABASE_URL!.trim();
  if (defaultPostgresCache && defaultPostgresCache.url === databaseUrl) {
    return defaultPostgresCache.store;
  }

  const rawStore = createPostgresRecordStore({ connectionString: databaseUrl });
  const wrappedStore: GrowthRecordStore = {
    getHealthSnapshot: () => rawStore.getHealthSnapshot(),
    listRecords: () => rawStore.listRecords(),
    syncBatch: (requestBody) => rawStore.syncBatch(requestBody),
    close: async () => {
      if (defaultPostgresCache?.store === wrappedStore) {
        defaultPostgresCache = null;
      }
      await rawStore.close?.();
    }
  };

  defaultPostgresCache = { url: databaseUrl, store: wrappedStore };
  return wrappedStore;
}

export async function resetDefaultPostgresStoreForTests(): Promise<void> {
  const existing = defaultPostgresCache;
  defaultPostgresCache = null;
  if (existing?.store.close) {
    await existing.store.close();
  }
}
