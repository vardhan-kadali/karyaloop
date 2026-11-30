import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createJsonRecordStore,
  resolveDataFilePath,
  StoreCorruptionError
} from '../server/store/jsonStore';
import {
  PRE_M7_SCREENING_FLAG,
  PRE_M7_SCREENING_LABEL,
  type ServerGrowthRecord,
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
const TS_1 = '2026-11-29T06:00:00.000Z';
const TS_2 = '2026-11-29T07:00:00.000Z';

const tempDirs: string[] = [];
const originalDataFileEnv = process.env.DATA_FILE_PATH;

async function makeTempDir(prefix = 'karyaloop-m6-store-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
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
    confirmationMethod: 'voice',
    confirmationKeyword: 'Avunu',
    confirmedAt: TS_1,
    screeningFlag: PRE_M7_SCREENING_FLAG,
    screeningLabel: PRE_M7_SCREENING_LABEL,
    createdAt: TS_1,
    updatedAt: TS_1,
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

afterEach(async () => {
  if (originalDataFileEnv === undefined) {
    delete process.env.DATA_FILE_PATH;
  } else {
    process.env.DATA_FILE_PATH = originalDataFileEnv;
  }

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('M6 JSON Store Persistence, Path Safety & Restart Durability', () => {
  it('1. resolves data path precedence cleanly and probes missing files without creating directories', async () => {
    const root = await makeTempDir();
    const customPath = path.join(root, 'env-store.json');
    process.env.DATA_FILE_PATH = customPath;

    expect(resolveDataFilePath()).toBe(path.resolve(customPath));
    expect(resolveDataFilePath(path.join(root, 'explicit.json'))).toBe(
      path.resolve(root, 'explicit.json')
    );

    const nestedDir = path.join(root, 'nested', 'not-created-yet');
    const missingFile = path.join(nestedDir, 'synced-records.json');
    const store = createJsonRecordStore({ dataFilePath: missingFile });

    expect(await store.getHealthSnapshot()).toEqual({
      type: 'json-file',
      ready: true,
      recordCount: 0
    });
    expect(await store.listRecords()).toEqual({
      count: 0,
      records: []
    });
    await expect(fs.access(nestedDir)).rejects.toThrow();
  });

  it('2. reports unready/error when ancestor is a file or dataFilePath is a directory', async () => {
    const root = await makeTempDir();
    const blockerFile = path.join(root, 'blocker');
    await fs.writeFile(blockerFile, 'not a directory', 'utf8');

    const blockedStore = createJsonRecordStore({
      dataFilePath: path.join(blockerFile, 'child', 'records.json')
    });
    expect(await blockedStore.getHealthSnapshot()).toEqual({
      type: 'json-file',
      ready: false,
      recordCount: 0
    });
    await expect(blockedStore.listRecords()).rejects.toThrow(StoreCorruptionError);

    const syncOutcome = await blockedStore.syncBatch(makeBatch([makeRecordPayload()]));
    expect(syncOutcome.kind).toBe('storage_error');
    if (syncOutcome.kind === 'storage_error') {
      expect(syncOutcome.statusCode).toBe(500);
      expect(syncOutcome.body.error).toBe('STORAGE_WRITE_ERROR');
      expect(syncOutcome.body.message).toBe(
        'Server storage is corrupted or invalid; batch unacknowledged.'
      );
      expect(syncOutcome.body.message).not.toContain(blockerFile);
      expect(syncOutcome.body.failed[0]).toMatchObject({
        recordIndex: 0,
        id: ID_1,
        code: 'INTERNAL_ERROR',
        retryable: true,
        message: 'Server storage is corrupted or invalid; batch unacknowledged.'
      });
    }

    const dirAsFile = path.join(root, 'dir-instead-of-file');
    await fs.mkdir(dirAsFile);
    const dirStore = createJsonRecordStore({ dataFilePath: dirAsFile });
    expect(await dirStore.getHealthSnapshot()).toEqual({
      type: 'json-file',
      ready: false,
      recordCount: 0
    });
    await expect(dirStore.listRecords()).rejects.toThrow(StoreCorruptionError);
  });

  it('3. persists envelope atomically, cleans temp files, and reloads newest-first across store restart', async () => {
    const root = await makeTempDir();
    const dataFilePath = path.join(root, 'volume', 'synced-records.json');
    const store1 = createJsonRecordStore({ dataFilePath });

    const rOlder = makeRecordPayload({ id: ID_1, createdAt: TS_0, updatedAt: TS_0, confirmedAt: TS_0 });
    const rNewer = makeRecordPayload({
      id: ID_2,
      childName: 'Demo Kiran',
      createdAt: TS_1,
      updatedAt: TS_1,
      confirmedAt: TS_1
    });

    const res = await store1.syncBatch(makeBatch([rOlder, rNewer], BATCH_1));
    expect(res.kind).toBe('ok');
    if (res.kind === 'ok') {
      expect(res.body.synced).toEqual([
        { id: ID_1, status: 'created' },
        { id: ID_2, status: 'created' }
      ]);
      expect(res.body.failed).toEqual([]);
    }

    const dirEntries = await fs.readdir(path.dirname(dataFilePath));
    expect(dirEntries).toEqual(['synced-records.json']);

    const rawFile = JSON.parse(await fs.readFile(dataFilePath, 'utf8')) as {
      schemaVersion: number;
      updatedAt: string;
      records: ServerGrowthRecord[];
    };
    expect(rawFile.schemaVersion).toBe(1);
    expect(rawFile.records).toHaveLength(2);

    // Simulate container restart by creating a second store instance against the same file
    const store2 = createJsonRecordStore({ dataFilePath });
    expect(await store2.getHealthSnapshot()).toEqual({
      type: 'json-file',
      ready: true,
      recordCount: 2
    });
    const list = await store2.listRecords();
    expect(list.count).toBe(2);
    expect(list.records.map((r) => r.id)).toEqual([ID_2, ID_1]);
    expect(typeof list.records[0].syncedAt).toBe('string');
  });

  it('4. handles existing legacy bare-array format accurately and detects external disk deletion', async () => {
    const root = await makeTempDir();
    const dataFilePath = path.join(root, 'legacy.json');

    const validLegacyRow: ServerGrowthRecord = {
      ...makeRecordPayload({ id: ID_1 }),
      syncedAt: TS_2
    };
    await fs.writeFile(dataFilePath, JSON.stringify([validLegacyRow]), 'utf8');

    const store = createJsonRecordStore({ dataFilePath });
    expect(await store.getHealthSnapshot()).toEqual({
      type: 'json-file',
      ready: true,
      recordCount: 1
    });
    expect((await store.listRecords()).records.map((r) => r.id)).toEqual([ID_1]);

    // Bare array missing valid UTC syncedAt is rejected as corruption
    const missingSyncedAtPath = path.join(root, 'legacy-no-syncedAt.json');
    await fs.writeFile(missingSyncedAtPath, JSON.stringify([makeRecordPayload()]), 'utf8');
    const badLegacyStore = createJsonRecordStore({ dataFilePath: missingSyncedAtPath });
    await expect(badLegacyStore.listRecords()).rejects.toThrow(StoreCorruptionError);

    // Unsupported schemaVersion is rejected as corruption
    const futureSchemaPath = path.join(root, 'v2.json');
    await fs.writeFile(
      futureSchemaPath,
      JSON.stringify({ schemaVersion: 2, records: [validLegacyRow] }),
      'utf8'
    );
    const v2Store = createJsonRecordStore({ dataFilePath: futureSchemaPath });
    await expect(v2Store.listRecords()).rejects.toThrow(StoreCorruptionError);

    // Deleting file externally resets cached view cleanly on next probe
    await fs.rm(dataFilePath);
    expect(await store.getHealthSnapshot()).toEqual({
      type: 'json-file',
      ready: true,
      recordCount: 0
    });
    expect(await store.listRecords()).toEqual({ count: 0, records: [] });
  });

  it('5. refuses to overwrite corrupt JSON files across syntax, root shape, schema, and duplicate UUID errors', async () => {
    const root = await makeTempDir();
    const validPersisted: ServerGrowthRecord = {
      ...makeRecordPayload({ id: ID_1 }),
      syncedAt: TS_2
    };
    const corruptInputs: string[] = [
      '   ',
      '{ "broken": ',
      JSON.stringify({ wrongRoot: true }),
      JSON.stringify({ schemaVersion: 1, records: [{ ...validPersisted, weightKg: -5 }] }),
      JSON.stringify({
        schemaVersion: 1,
        records: [
          validPersisted,
          { ...validPersisted, id: ID_1.toUpperCase() }
        ]
      })
    ];

    for (const [idx, rawContent] of corruptInputs.entries()) {
      const filePath = path.join(root, `corrupt-${idx}.json`);
      await fs.writeFile(filePath, rawContent, 'utf8');
      const store = createJsonRecordStore({ dataFilePath: filePath });

      expect(await store.getHealthSnapshot()).toEqual({
        type: 'json-file',
        ready: false,
        recordCount: 0
      });
      await expect(store.listRecords()).rejects.toThrow(StoreCorruptionError);

      const syncRes = await store.syncBatch(
        makeBatch([
          makeRecordPayload({ id: ID_2 }),
          makeRecordPayload({ id: ID_3, weightKg: 0 })
        ])
      );
      expect(syncRes.kind).toBe('storage_error');
      if (syncRes.kind === 'storage_error') {
        expect(syncRes.statusCode).toBe(500);
        expect(syncRes.body.error).toBe('STORAGE_WRITE_ERROR');
        expect(syncRes.body.message).toBe(
          'Server storage is corrupted or invalid; batch unacknowledged.'
        );
        expect(syncRes.body.failed).toEqual([
          {
            recordIndex: 0,
            id: ID_2,
            code: 'INTERNAL_ERROR',
            retryable: true,
            message: 'Server storage is corrupted or invalid; batch unacknowledged.'
          },
          expect.objectContaining({
            recordIndex: 1,
            id: ID_3,
            code: 'VALIDATION_ERROR',
            retryable: false
          })
        ]);
      }

      // Corrupt bytes on disk remain untouched
      expect(await fs.readFile(filePath, 'utf8')).toBe(rawContent);
    }
  });
});

describe('M6 JSON Store Idempotency, Stale Protection, Partial Batches & Fault Injection', () => {
  it('6. handles duplicate idempotency, newer updates, older STALE_RECORD, and equal-timestamp conflicts', async () => {
    const root = await makeTempDir();
    const dataFilePath = path.join(root, 'records.json');
    const store = createJsonRecordStore({ dataFilePath });

    const base = makeRecordPayload({
      id: ID_1,
      createdAt: TS_0,
      confirmedAt: TS_0,
      updatedAt: '2026-11-29T06:00:00.1Z'
    });
    const createRes = await store.syncBatch(makeBatch([base], BATCH_1));
    expect(createRes.kind).toBe('ok');

    const afterCreate = (await store.listRecords()).records[0];
    const statBeforeDup = await fs.stat(dataFilePath);

    // Same timestamp (.100Z == .1Z) + NFKC/whitespace-equivalent text => duplicate (no rewrite)
    const duplicate = makeRecordPayload({
      id: ID_1,
      childName: '  Demo Ananya  ',
      rawTranscript: `  ${base.rawTranscript} `,
      createdAt: TS_0,
      confirmedAt: TS_0,
      updatedAt: '2026-11-29T06:00:00.100Z'
    });
    const dupRes = await store.syncBatch(makeBatch([duplicate], BATCH_2));
    expect(dupRes.kind).toBe('ok');
    if (dupRes.kind === 'ok') {
      expect(dupRes.body.synced).toEqual([{ id: ID_1, status: 'duplicate' }]);
      expect(dupRes.body.failed).toEqual([]);
    }
    const statAfterDup = await fs.stat(dataFilePath);
    expect(statAfterDup.mtimeMs).toBe(statBeforeDup.mtimeMs);
    expect((await store.listRecords()).records[0].syncedAt).toBe(afterCreate.syncedAt);

    // Same timestamp + mutated measurement => STALE_RECORD with serverUpdatedAt
    const equalTsConflict = makeRecordPayload({
      id: ID_1,
      weightKg: 14.2,
      createdAt: TS_0,
      confirmedAt: TS_0,
      updatedAt: '2026-11-29T06:00:00.100Z'
    });
    const conflictRes = await store.syncBatch(makeBatch([equalTsConflict], BATCH_3));
    expect(conflictRes.kind).toBe('ok');
    if (conflictRes.kind === 'ok') {
      expect(conflictRes.body.synced).toEqual([]);
      expect(conflictRes.body.failed).toEqual([
        expect.objectContaining({
          recordIndex: 0,
          id: ID_1,
          code: 'STALE_RECORD',
          retryable: false,
          serverUpdatedAt: base.updatedAt
        })
      ]);
    }

    // Older updatedAt => STALE_RECORD preserving existing server weightKg
    const olderRes = await store.syncBatch(
      makeBatch([
        makeRecordPayload({
          id: ID_1,
          weightKg: 9.1,
          createdAt: TS_0,
          confirmedAt: TS_0,
          updatedAt: TS_0
        })
      ])
    );
    expect(olderRes.kind).toBe('ok');
    if (olderRes.kind === 'ok') {
      expect(olderRes.body.failed[0]).toMatchObject({
        recordIndex: 0,
        id: ID_1,
        code: 'STALE_RECORD',
        retryable: false,
        serverUpdatedAt: base.updatedAt
      });
    }
    expect((await store.listRecords()).records[0].weightKg).toBe(11.5);

    // Strictly newer updatedAt => updated
    const newerRes = await store.syncBatch(
      makeBatch([
        makeRecordPayload({
          id: ID_1,
          weightKg: 12.1,
          createdAt: TS_0,
          confirmedAt: TS_0,
          updatedAt: TS_2
        })
      ])
    );
    expect(newerRes.kind).toBe('ok');
    if (newerRes.kind === 'ok') {
      expect(newerRes.body.synced).toEqual([{ id: ID_1, status: 'updated' }]);
      expect(newerRes.body.failed).toEqual([]);
    }
    expect((await store.listRecords()).records[0].weightKg).toBe(12.1);
  });

  it('7. processes partial batches accurately and skips disk writes when all items fail', async () => {
    const root = await makeTempDir();
    const noWritePath = path.join(root, 'all-invalid.json');
    const cleanStore = createJsonRecordStore({ dataFilePath: noWritePath });

    const allBad = await cleanStore.syncBatch(
      makeBatch([makeRecordPayload({ id: ID_1, heightCm: -1 })])
    );
    expect(allBad.kind).toBe('ok');
    if (allBad.kind === 'ok') {
      expect(allBad.body.synced).toEqual([]);
      expect(allBad.body.failed).toHaveLength(1);
      expect(allBad.body.failed[0].code).toBe('VALIDATION_ERROR');
    }
    await expect(fs.access(noWritePath)).rejects.toThrow();

    // Seed ID_2 at TS_2, then run mixed partial batch: create ID_1, invalid ID_3, stale ID_2, create ID_4
    const seedPath = path.join(root, 'partial.json');
    const store = createJsonRecordStore({ dataFilePath: seedPath });
    await store.syncBatch(
      makeBatch([makeRecordPayload({ id: ID_2, createdAt: TS_0, confirmedAt: TS_0, updatedAt: TS_2 })])
    );

    const mixed = await store.syncBatch(
      makeBatch([
        makeRecordPayload({ id: ID_1, updatedAt: TS_1 }),
        makeRecordPayload({ id: ID_3, ageInputValue: 999 }),
        makeRecordPayload({ id: ID_2, createdAt: TS_0, confirmedAt: TS_0, updatedAt: TS_1 }),
        makeRecordPayload({ id: ID_4, updatedAt: TS_1 })
      ])
    );
    expect(mixed.kind).toBe('ok');
    if (mixed.kind === 'ok') {
      expect(mixed.body.synced).toEqual([
        { id: ID_1, status: 'created' },
        { id: ID_4, status: 'created' }
      ]);
      expect(mixed.body.failed).toEqual([
        expect.objectContaining({
          recordIndex: 1,
          id: ID_3,
          code: 'VALIDATION_ERROR',
          retryable: false
        }),
        expect.objectContaining({
          recordIndex: 2,
          id: ID_2,
          code: 'STALE_RECORD',
          retryable: false,
          serverUpdatedAt: TS_2
        })
      ]);
    }
    expect((await store.getHealthSnapshot()).recordCount).toBe(3);
  });

  it('8. rolls back failed atomic writes via fsHooks, cleans temp files, zero-acks synced, and sanitizes errors', async () => {
    const root = await makeTempDir();
    const dataFilePath = path.join(root, 'atomic.json');
    const seedStore = createJsonRecordStore({ dataFilePath });
    await seedStore.syncBatch(
      makeBatch([makeRecordPayload({ id: ID_1, createdAt: TS_0, confirmedAt: TS_0, updatedAt: TS_2 })])
    );
    const initialRaw = await fs.readFile(dataFilePath, 'utf8');

    const hookNames: Array<keyof Pick<
      NonNullable<Parameters<typeof createJsonRecordStore>[0]>['fsHooks'] & object,
      'onBeforeMkdir' | 'onBeforeWriteTemp' | 'onBeforeRename'
    >> = ['onBeforeMkdir', 'onBeforeWriteTemp', 'onBeforeRename'];

    for (const hook of hookNames) {
      const faultyStore = createJsonRecordStore({
        dataFilePath,
        fsHooks: {
          [hook]: () => {
            throw new Error(`EACCES: secret failure at ${dataFilePath} during ${hook}`);
          }
        }
      });

      const batch = makeBatch([
        makeRecordPayload({ id: ID_2, updatedAt: TS_1 }),
        makeRecordPayload({ id: ID_3, weightKg: 0 }),
        makeRecordPayload({ id: ID_1, createdAt: TS_0, confirmedAt: TS_0, updatedAt: TS_1 })
      ]);

      const res = await faultyStore.syncBatch(batch);
      expect(res.kind).toBe('storage_error');
      if (res.kind === 'storage_error') {
        expect(res.statusCode).toBe(500);
        expect('synced' in res.body).toBe(false);
        expect(res.body.error).toBe('STORAGE_WRITE_ERROR');
        expect(res.body.retryable).toBe(true);
        expect(res.body.message).toBe('Atomic JSON storage write failed; batch unacknowledged.');
        expect(res.body.message).not.toContain('EACCES');
        expect(res.body.message).not.toContain(dataFilePath);

        expect(res.body.failed).toEqual([
          {
            recordIndex: 0,
            id: ID_2,
            code: 'INTERNAL_ERROR',
            retryable: true,
            message: 'Atomic JSON storage write failed; batch unacknowledged.'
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
          })
        ]);
      }

      // Disk state & dir clean (zero .tmp remnants)
      expect(await fs.readFile(dataFilePath, 'utf8')).toBe(initialRaw);
      expect(await fs.readdir(root)).toEqual(['atomic.json']);
      expect((await faultyStore.getHealthSnapshot()).recordCount).toBe(1);
    }
  });

  it('9. serializes concurrent syncBatch calls via withWriteLock without losing updates', async () => {
    const root = await makeTempDir();
    const dataFilePath = path.join(root, 'concurrent.json');
    const store = createJsonRecordStore({ dataFilePath });

    const [res1, res2] = await Promise.all([
      store.syncBatch(makeBatch([makeRecordPayload({ id: ID_1 })], BATCH_1)),
      store.syncBatch(
        makeBatch([makeRecordPayload({ id: ID_2, childName: 'Demo Ravi' })], BATCH_2)
      )
    ]);

    expect(res1.kind).toBe('ok');
    expect(res2.kind).toBe('ok');
    expect((await store.getHealthSnapshot()).recordCount).toBe(2);
    expect((await store.listRecords()).count).toBe(2);
  });
});
