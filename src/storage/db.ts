import Dexie, { type DexieOptions, type EntityTable } from 'dexie';
import type { GrowthRecord } from '../types/growth';

export const KARYALOOP_DB_NAME = 'KaryaLoopDB';
export const KARYALOOP_RECORDS_SCHEMA =
  'id, syncStatus, syncRetryable, screeningFlag, language, createdAt, updatedAt, childName';

/**
 * Offline IndexedDB store defined per SPEC.md Section 1.5.
 */
export class KaryaLoopDB extends Dexie {
  records!: EntityTable<GrowthRecord, 'id'>;

  constructor(name = KARYALOOP_DB_NAME, options?: DexieOptions) {
    super(name, options);
    this.version(1).stores({
      records: KARYALOOP_RECORDS_SCHEMA
    });
  }
}

export function createKaryaLoopDb(
  name = KARYALOOP_DB_NAME,
  options?: DexieOptions
): KaryaLoopDB {
  return new KaryaLoopDB(name, options);
}

let sharedDbInstance: KaryaLoopDB | null = null;

/**
 * Lazy singleton avoids touching global indexedDB at module import time in non-DOM tests.
 */
export function getKaryaLoopDb(): KaryaLoopDB {
  if (!sharedDbInstance) {
    sharedDbInstance = createKaryaLoopDb();
  }
  return sharedDbInstance;
}
