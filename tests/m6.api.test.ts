import fs from 'node:fs/promises';
import http, { type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import { createJsonRecordStore, type JsonRecordStore } from '../server/store/jsonStore';
import {
  PRE_M7_SCREENING_FLAG,
  PRE_M7_SCREENING_LABEL,
  type HealthPayload,
  type SyncBatchRequest,
  type SyncRecordPayload
} from '../server/validation/syncValidation';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';
const BATCH_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TS_1 = '2026-11-29T06:00:00.000Z';
const TS_2 = '2026-11-29T07:00:00.000Z';

const tempDirs: string[] = [];
const openServers: Server[] = [];
const originalLlmKey = process.env.LLM_API_KEY;

async function makeTempDir(prefix = 'karyaloop-m6-api-'): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function startServer(
  options: Parameters<typeof createApp>[0]
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const app = createApp(options);
  const server = http.createServer(app);
  openServers.push(server);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to resolve ephemeral server port.');
  }

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      })
  };
}

function sendRawHttp(
  baseUrl: string,
  method: string,
  urlPath: string,
  headers: Record<string, string>,
  body: string | Buffer
): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }> {
  const parsed = new URL(urlPath, baseUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: parsed.pathname + parsed.search,
        method,
        headers
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text: Buffer.concat(chunks).toString('utf8')
          });
        });
      }
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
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
  if (originalLlmKey === undefined) {
    delete process.env.LLM_API_KEY;
  } else {
    process.env.LLM_API_KEY = originalLlmKey;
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

describe('M6 API Health, Sync, Records & Contract Tests', () => {
  it('1. GET /api/health preserves M0 contract, reflects LLM env state, and tracks live store readiness/count', async () => {
    delete process.env.LLM_API_KEY;
    const dir = await makeTempDir();
    const dataFilePath = path.join(dir, 'store.json');
    const store = createJsonRecordStore({ dataFilePath });
    const { baseUrl } = await startServer({ store, isProdStatic: false });

    const r1 = await fetch(`${baseUrl}/api/health`);
    expect(r1.status).toBe(200);
    expect(r1.headers.get('x-powered-by')).toBeNull();
    const p1 = (await r1.json()) as HealthPayload;
    expect(p1.status).toBe('ok');
    expect(p1.service).toBe('karyaloop');
    expect(Number.isNaN(Date.parse(p1.timestamp))).toBe(false);
    expect(p1.storage).toEqual({ type: 'json-file', ready: true, recordCount: 0 });
    expect(p1.llm).toEqual({ configured: false, status: 'key not set' });

    // Sync one record -> count reflects immediately
    await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makeBatch([makeRecordPayload()]))
    });
    const r2 = await fetch(`${baseUrl}/api/health`);
    const p2 = (await r2.json()) as HealthPayload;
    expect(p2.storage.recordCount).toBe(1);

    // LLM_API_KEY configured
    process.env.LLM_API_KEY = 'demo-nonempty-token';
    const r3 = await fetch(`${baseUrl}/api/health`);
    const p3 = (await r3.json()) as HealthPayload;
    expect(p3.llm).toEqual({ configured: true, status: 'configured' });

    // Corrupt store reports storage.ready === false cleanly on /api/health
    await fs.writeFile(dataFilePath, '{not-valid-json', 'utf8');
    const r4 = await fetch(`${baseUrl}/api/health`);
    expect(r4.status).toBe(200);
    const p4 = (await r4.json()) as HealthPayload;
    expect(p4.storage).toEqual({ type: 'json-file', ready: false, recordCount: 0 });
  });

  it('2. POST /api/sync persists partial batches and GET /api/records returns accurate count and newest-first ordering', async () => {
    const dir = await makeTempDir();
    const store = createJsonRecordStore({ dataFilePath: path.join(dir, 'records.json') });
    const { baseUrl } = await startServer({ store, isProdStatic: false });

    const syncRes = await fetch(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        makeBatch([
          makeRecordPayload({ id: ID_1, createdAt: TS_1, updatedAt: TS_1, confirmedAt: TS_1 }),
          makeRecordPayload({ id: ID_2, createdAt: TS_2, updatedAt: TS_2, confirmedAt: TS_2 }),
          makeRecordPayload({ id: ID_3, weightKg: 0 })
        ])
      )
    });
    expect(syncRes.status).toBe(200);
    const syncBody = (await syncRes.json()) as {
      batchId: string;
      synced: Array<{ id: string; status: string }>;
      failed: Array<{ recordIndex: number; code: string; retryable: boolean }>;
    };
    expect(syncBody.batchId).toBe(BATCH_1);
    expect(syncBody.synced).toEqual([
      { id: ID_1, status: 'created' },
      { id: ID_2, status: 'created' }
    ]);
    expect(syncBody.failed).toHaveLength(1);
    expect(syncBody.failed[0]).toMatchObject({
      recordIndex: 2,
      code: 'VALIDATION_ERROR',
      retryable: false
    });

    const listRes = await fetch(`${baseUrl}/api/records`);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      count: number;
      records: Array<{ id: string }>;
    };
    expect(listBody.count).toBe(2);
    expect(listBody.records.map((r) => r.id)).toEqual([ID_2, ID_1]);
  });

  it('3. POST /api/sync rejects invalid batch envelopes with 400 INVALID_BATCH before invoking store.syncBatch', async () => {
    const syncSpy = vi.fn<JsonRecordStore['syncBatch']>();
    const mockStore: JsonRecordStore = {
      dataFilePath: '/tmp/unused.json',
      getHealthSnapshot: async () => ({ type: 'json-file', ready: true, recordCount: 0 }),
      listRecords: async () => ({ count: 0, records: [] }),
      syncBatch: syncSpy
    };
    const { baseUrl } = await startServer({ store: mockStore, isProdStatic: false });

    const invalidBodies: Array<{ contentType: string; raw: string }> = [
      { contentType: 'application/json', raw: JSON.stringify(['not-an-object']) },
      { contentType: 'application/json', raw: JSON.stringify({ batchId: 'bad', clientTimestamp: TS_1, records: [makeRecordPayload()] }) },
      { contentType: 'application/json', raw: JSON.stringify({ batchId: BATCH_1, clientTimestamp: 'bad-date', records: [makeRecordPayload()] }) },
      { contentType: 'application/json', raw: JSON.stringify({ batchId: BATCH_1, clientTimestamp: TS_1, records: [] }) },
      {
        contentType: 'application/json',
        raw: JSON.stringify({
          batchId: BATCH_1,
          clientTimestamp: TS_1,
          records: Array.from({ length: 101 }, () => makeRecordPayload())
        })
      },
      { contentType: 'text/plain', raw: JSON.stringify(makeBatch([makeRecordPayload()])) }
    ];

    for (const tc of invalidBodies) {
      const res = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { 'Content-Type': tc.contentType },
        body: tc.raw
      });
      expect(res.status).toBe(400);
      const errJson = (await res.json()) as { error: string; details?: string[] };
      expect(errJson.error).toBe('INVALID_BATCH');
      expect(Array.isArray(errJson.details)).toBe(true);
    }

    expect(syncSpy).not.toHaveBeenCalled();
  });

  it('4. enforces 2 MB limit (413), malformed JSON (400), unsupported charset/encoding (415), and malformed gzip behavior', async () => {
    const dir = await makeTempDir();
    const store = createJsonRecordStore({ dataFilePath: path.join(dir, 'limits.json') });
    const { baseUrl } = await startServer({ store, isProdStatic: false });

    // Malformed JSON -> 400 INVALID_BATCH
    const badJson = await sendRawHttp(
      baseUrl,
      'POST',
      '/api/sync',
      { 'Content-Type': 'application/json' },
      '{ "batchId": '
    );
    expect(badJson.status).toBe(400);
    expect(JSON.parse(badJson.text)).toEqual({
      error: 'INVALID_BATCH',
      message: 'Malformed JSON request body.',
      details: ['Request body could not be parsed as valid JSON.']
    });

    // Oversized (> 2 MB) JSON payload -> 413 PAYLOAD_TOO_LARGE
    const hugePadding = 'a'.repeat(2 * 1024 * 1024 + 4096);
    const oversizedBody = JSON.stringify({ padding: hugePadding });
    const tooLarge = await sendRawHttp(
      baseUrl,
      'POST',
      '/api/sync',
      {
        'Content-Type': 'application/json',
        'Content-Length': String(Buffer.byteLength(oversizedBody))
      },
      oversizedBody
    );
    expect(tooLarge.status).toBe(413);
    expect(JSON.parse(tooLarge.text)).toEqual({
      error: 'PAYLOAD_TOO_LARGE',
      message: 'Request body exceeds the 2 MB JSON payload limit.'
    });

    // Unsupported non-UTF charset per Express jsonParser -> 415 UNSUPPORTED_MEDIA_TYPE
    const badCharset = await sendRawHttp(
      baseUrl,
      'POST',
      '/api/sync',
      { 'Content-Type': 'application/json; charset=iso-8859-1' },
      JSON.stringify(makeBatch([makeRecordPayload()]))
    );
    expect(badCharset.status).toBe(415);
    expect(JSON.parse(badCharset.text)).toEqual({
      error: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Unsupported request encoding or content type.'
    });

    // Genuinely unsupported content-encoding ("br") -> 415 UNSUPPORTED_MEDIA_TYPE
    const unsupportedEncoding = await sendRawHttp(
      baseUrl,
      'POST',
      '/api/sync',
      {
        'Content-Type': 'application/json',
        'Content-Encoding': 'br'
      },
      JSON.stringify(makeBatch([makeRecordPayload()]))
    );
    expect(unsupportedEncoding.status).toBe(415);
    expect(JSON.parse(unsupportedEncoding.text)).toEqual({
      error: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Unsupported request encoding or content type.'
    });

    // Malformed gzip stream: body-parser supports gzip, zlib fails decompression ->
    // Express read.js wraps error as status 400 (not syntax/encoding error), so server/app.ts sanitizes to 500 INTERNAL_ERROR without leaking zlib details
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const badGzipBytes = Buffer.from('not-actually-gzip-compressed-bytes', 'utf8');
      const malformedGzip = await sendRawHttp(
        baseUrl,
        'POST',
        '/api/sync',
        {
          'Content-Type': 'application/json',
          'Content-Encoding': 'gzip',
          'Content-Length': String(badGzipBytes.length)
        },
        badGzipBytes
      );
      expect(malformedGzip.status).toBe(500);
      expect(JSON.parse(malformedGzip.text)).toEqual({
        error: 'INTERNAL_ERROR',
        message: 'Unexpected internal server error.'
      });
      expect(malformedGzip.text).not.toMatch(/zlib|gunzip|incorrect header check/i);
    } finally {
      errSpy.mockRestore();
    }
  });

  it('5. sanitizes STORAGE_READ_ERROR, STORAGE_WRITE_ERROR, and unhandled INTERNAL_ERROR responses without leaking paths', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const secretPath = '/var/lib/karyaloop/secret/synced-records.json';
      const failingStore: JsonRecordStore = {
        dataFilePath: secretPath,
        getHealthSnapshot: async () => {
          throw new Error(`EACCES opening ${secretPath}`);
        },
        listRecords: async () => {
          throw new Error(`ENOENT reading ${secretPath}`);
        },
        syncBatch: async () => {
          throw new Error(`EIO writing ${secretPath}`);
        }
      };

      const { baseUrl } = await startServer({ store: failingStore, isProdStatic: false });

      const recRes = await fetch(`${baseUrl}/api/records`);
      expect(recRes.status).toBe(500);
      const recText = await recRes.text();
      expect(JSON.parse(recText)).toEqual({
        error: 'STORAGE_READ_ERROR',
        message: 'Server storage is unavailable or corrupted; unable to read records.'
      });
      expect(recText).not.toContain(secretPath);
      expect(recText).not.toContain('ENOENT');

      const healthRes = await fetch(`${baseUrl}/api/health`);
      expect(healthRes.status).toBe(500);
      const healthText = await healthRes.text();
      expect(JSON.parse(healthText)).toEqual({
        error: 'INTERNAL_ERROR',
        message: 'Unexpected internal server error.'
      });
      expect(healthText).not.toContain(secretPath);

      const syncRes = await fetch(`${baseUrl}/api/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(makeBatch([makeRecordPayload()]))
      });
      expect(syncRes.status).toBe(500);
      const syncText = await syncRes.text();
      expect(JSON.parse(syncText)).toEqual({
        error: 'INTERNAL_ERROR',
        message: 'Unexpected internal server error.'
      });
      expect(syncText).not.toContain(secretPath);
      expect(syncText).not.toContain('EIO');
    } finally {
      errSpy.mockRestore();
    }
  });

  it('6. handles unknown /api/* JSON 404, production SPA static fallback vs dev mode, and missing dist startup failure', async () => {
    const dir = await makeTempDir();
    const distDir = path.join(dir, 'dist');
    await fs.mkdir(distDir, { recursive: true });
    await fs.writeFile(
      path.join(distDir, 'index.html'),
      '<!doctype html><html><body>KaryaLoop SPA Shell</body></html>',
      'utf8'
    );

    const store = createJsonRecordStore({ dataFilePath: path.join(dir, 'records.json') });

    // Production static mode
    const prod = await startServer({ store, isProdStatic: true, distDir });
    const rootRes = await fetch(`${prod.baseUrl}/`);
    expect(rootRes.status).toBe(200);
    expect(await rootRes.text()).toContain('KaryaLoop SPA Shell');

    const spaRouteRes = await fetch(`${prod.baseUrl}/entries/review`);
    expect(spaRouteRes.status).toBe(200);
    expect(await spaRouteRes.text()).toContain('KaryaLoop SPA Shell');

    // Unknown API paths stay JSON 404 even in prod static mode
    const api404Get = await fetch(`${prod.baseUrl}/api/does-not-exist`);
    expect(api404Get.status).toBe(404);
    expect(api404Get.headers.get('content-type')).toContain('application/json');
    expect(await api404Get.json()).toEqual({
      error: 'NOT_FOUND',
      message: 'API route not found.'
    });

    const api404Post = await fetch(`${prod.baseUrl}/api/sync/extra`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    expect(api404Post.status).toBe(404);
    expect(await api404Post.json()).toEqual({
      error: 'NOT_FOUND',
      message: 'API route not found.'
    });
    await prod.close();

    // Development mode must never serve dist/index.html
    const dev = await startServer({ store, isProdStatic: false, distDir });
    const devRoot = await fetch(`${dev.baseUrl}/`);
    expect(devRoot.status).toBe(404);
    expect(await devRoot.json()).toMatchObject({ error: 'DEV_API_ONLY' });

    const devApi404 = await fetch(`${dev.baseUrl}/api/unknown`);
    expect(devApi404.status).toBe(404);
    expect(await devApi404.json()).toEqual({
      error: 'NOT_FOUND',
      message: 'API route not found.'
    });
    await dev.close();

    // Missing production index.html fails fast on startup
    const missingDist = path.join(dir, 'missing-dist');
    expect(() => createApp({ store, isProdStatic: true, distDir: missingDist })).toThrow(
      /Missing production frontend build/
    );
  });
});
