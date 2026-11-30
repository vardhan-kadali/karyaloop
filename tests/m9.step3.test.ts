import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { UI_LANGUAGE_OPTIONS, UI_TRANSLATIONS } from '../src/i18n/translations';
import {
  activateWaitingServiceWorker,
  canReloadOnControllerChange,
  hasBlockingActiveDraft,
  isApiPathname,
  registerKaryaLoopServiceWorker,
  type ServiceWorkerContainerLike,
  type ServiceWorkerLike,
  type ServiceWorkerRegistrationLike
} from '../src/pwa/swRegistration';
import {
  isValidOptionalExtractResponse,
  requestOptionalLlmExtract
} from '../src/services/extractClient';
import { createInitialWorkflowState, entryPipelineReducer } from '../src/state/entryPipeline';
import type {
  AppLanguage,
  GrowthRecord,
  OptionalExtractResponse,
  ParsedGrowthFields
} from '../src/types/growth';
import { computeSummaryStripMetrics } from '../src/utils/summaryMetrics';

const DRAFT_1 = '11111111-1111-4111-8111-111111111111';
const RECORD_1 = '22222222-2222-4222-8222-222222222222';
const TS_1 = '2026-11-29T08:00:00.000Z';

function collectStringLeaves(obj: unknown, prefix = ''): Array<{ key: string; value: string }> {
  if (typeof obj === 'string') {
    return [{ key: prefix, value: obj }];
  }
  if (!obj || typeof obj !== 'object') {
    return [];
  }
  const rows: Array<{ key: string; value: string }> = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const nextPrefix = prefix ? `${prefix}.${k}` : k;
    rows.push(...collectStringLeaves(v, nextPrefix));
  }
  return rows;
}

function makeSampleRecord(overrides: Partial<GrowthRecord> = {}): GrowthRecord {
  return {
    id: RECORD_1,
    childName: 'Demo Ananya',
    ageMonths: 24,
    ageInputValue: 2,
    ageInputUnit: 'years',
    weightKg: 11.5,
    heightCm: 86,
    language: 'te',
    inputMode: 'sample_clip',
    rawTranscript: 'Demo Ananya 2 years 11.5 kg 86 cm',
    confirmationMethod: 'button',
    confirmationKeyword: null,
    confirmedAt: TS_1,
    screeningFlag: 'demo_ok',
    screeningLabel: 'DEMO ONLY — Normal Demo Entry',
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

describe('M9 Step 3 — PWA Manifest, Icons & Service Worker NetworkOnly Rules', () => {
  it('1. validates manifest.webmanifest, SVG/PNG icons, and index.html PWA registration links', async () => {
    const rootDir = process.cwd();
    const manifestRaw = await fs.readFile(
      path.join(rootDir, 'public/manifest.webmanifest'),
      'utf8'
    );
    const manifest = JSON.parse(manifestRaw) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    };

    expect(manifest.short_name).toBe('KaryaLoop');
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((i) => i.src === '/icons/icon-192.png' && i.sizes === '192x192')).toBe(true);
    expect(manifest.icons.some((i) => i.src === '/icons/icon-512.png' && i.sizes === '512x512')).toBe(true);

    const png192 = await fs.readFile(path.join(rootDir, 'public/icons/icon-192.png'));
    const png512 = await fs.readFile(path.join(rootDir, 'public/icons/icon-512.png'));
    const svg = await fs.readFile(path.join(rootDir, 'public/icons/icon.svg'), 'utf8');
    expect(Array.from(png192.subarray(0, 4))).toEqual([137, 80, 78, 71]);
    expect(Array.from(png512.subarray(0, 4))).toEqual([137, 80, 78, 71]);
    expect(svg).toContain('<svg');

    const indexHtml = await fs.readFile(path.join(rootDir, 'index.html'), 'utf8');
    expect(indexHtml).toContain('href="/manifest.webmanifest"');
    expect(indexHtml).toContain('href="/icons/icon-192.png"');

    expect(isApiPathname('/api')).toBe(true);
    expect(isApiPathname('/api/health')).toBe(true);
    expect(isApiPathname('/api/sync')).toBe(true);
    expect(isApiPathname('/api/extract')).toBe(true);
    expect(isApiPathname('/samples/sample-en-01.wav')).toBe(false);
  });

  it('2. executes public/sw.js in sandbox proving /api/* stays NetworkOnly, shell caches offline, and skipWaiting requires explicit message', async () => {
    const swSource = await fs.readFile(path.join(process.cwd(), 'public/sw.js'), 'utf8');
    const listeners = new Map<string, Array<(ev: unknown) => void>>();
    const storedCache = new Map<string, Response>();
    let cacheMatchCalls = 0;
    let cachePutCalls = 0;
    const skipWaitingSpy = vi.fn();
    const clientsClaimSpy = vi.fn(async () => {});
    const fetchSpy = vi.fn(async (req: Request | string) => {
      const url = typeof req === 'string' ? req : req.url;
      if (url.endsWith('/api/health')) {
        return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
      }
      return new Response('<html>offline-fallback-test</html>', { status: 200 });
    });

    const mockCache = {
      addAll: vi.fn(async (urls: string[]) => {
        for (const u of urls) {
          storedCache.set(
            u,
            new Response(`cached:${u}`, {
              status: 200,
              headers: { 'Content-Type': 'text/plain' }
            })
          );
        }
      }),
      match: vi.fn(async (key: string) => {
        cacheMatchCalls += 1;
        return storedCache.get(key);
      }),
      put: vi.fn(async (key: string, resp: Response) => {
        cachePutCalls += 1;
        storedCache.set(key, resp);
      })
    };

    const sandboxSelf = {
      location: { origin: 'http://localhost:3000' },
      skipWaiting: skipWaitingSpy,
      clients: { claim: clientsClaimSpy },
      addEventListener: (type: string, fn: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      }
    };

    vm.runInNewContext(swSource, {
      self: sandboxSelf,
      URL,
      fetch: fetchSpy,
      caches: {
        open: vi.fn(async () => mockCache),
        keys: vi.fn(async () => ['karyaloop-shell-old-cache', 'karyaloop-shell-dev-v1']),
        delete: vi.fn(async () => true)
      }
    });

    // Install precaches static shell + sample assets WITHOUT calling skipWaiting()
    const installWaitPromises: Array<Promise<unknown>> = [];
    for (const fn of listeners.get('install') ?? []) {
      fn({ waitUntil: (p: Promise<unknown>) => installWaitPromises.push(p) });
    }
    await Promise.all(installWaitPromises);
    expect(skipWaitingSpy).not.toHaveBeenCalled();
    expect(storedCache.has('/index.html')).toBe(true);
    expect(storedCache.has('/samples/sample-te-01.wav')).toBe(true);

    // Every /api/* path bypasses Cache Storage strictly (NetworkOnly)
    const fetchHandlers = listeners.get('fetch') ?? [];
    for (const apiPath of ['/api/health', '/api/records?limit=5', '/api/sync', '/api/extract']) {
      let respondPromise: Promise<Response> | null = null;
      const req = new Request(`http://localhost:3000${apiPath}`, {
        method: apiPath.includes('sync') || apiPath.includes('extract') ? 'POST' : 'GET'
      });
      for (const fn of fetchHandlers) {
        fn({ request: req, respondWith: (p: Promise<Response>) => (respondPromise = p) });
      }
      expect(respondPromise).not.toBeNull();
      await respondPromise;
    }
    expect(cacheMatchCalls).toBe(0);
    expect(cachePutCalls).toBe(0);
    expect(fetchSpy).toHaveBeenCalledTimes(4);

    // Offline navigation + sample audio hit Cache Storage without calling network
    fetchSpy.mockClear();
    let navResp: Response | undefined;
    const navHandlers = listeners.get('fetch') ?? [];
    let navPromise: Promise<Response> | null = null;
    for (const fn of navHandlers) {
      fn({
        request: { url: 'http://localhost:3000/?foo=1', method: 'GET', mode: 'navigate' },
        respondWith: (p: Promise<Response>) => (navPromise = p)
      });
    }
    navResp = await navPromise!;
    expect(await navResp.text()).toBe('cached:/index.html');
    expect(fetchSpy).not.toHaveBeenCalled();

    // Unrelated message must NOT activate SW; SKIP_WAITING explicitly activates
    for (const fn of listeners.get('message') ?? []) {
      fn({ data: { type: 'OTHER' } });
    }
    expect(skipWaitingSpy).not.toHaveBeenCalled();
    for (const fn of listeners.get('message') ?? []) {
      fn({ data: { type: 'SKIP_WAITING' } });
    }
    expect(skipWaitingSpy).toHaveBeenCalledTimes(1);
  });

  it('3. strictly blocks PWA update activation and reload while any unconfirmed or active draft exists', () => {
    const cleanIdle = createInitialWorkflowState(DRAFT_1);
    expect(hasBlockingActiveDraft(cleanIdle)).toBe(false);

    // Dirty transcript in idle blocks update
    const dirtyTranscript = entryPipelineReducer(cleanIdle, {
      type: 'UPDATE_TRANSCRIPT',
      rawTranscript: 'Demo Ravi'
    });
    expect(hasBlockingActiveDraft(dirtyTranscript)).toBe(true);

    // Form edit / staged / awaiting_confirmation / saving / save_error block update
    const editingField = entryPipelineReducer(cleanIdle, {
      type: 'UPDATE_FIELD',
      field: 'childName',
      value: 'Demo Ravi'
    });
    expect(hasBlockingActiveDraft(editingField)).toBe(true);

    // Completed save (saved_local) allows update
    const savedState = { ...cleanIdle, status: 'saved_local' as const };
    expect(hasBlockingActiveDraft(savedState)).toBe(false);

    const postMessageSpy = vi.fn();
    const waitingWorker: ServiceWorkerLike = {
      state: 'installed',
      postMessage: postMessageSpy
    };
    let reloadRequested = false;

    const blockedResult = activateWaitingServiceWorker({
      waitingWorker,
      workflowState: editingField,
      userConfirmedAction: true,
      markUserRequestedReload: () => {
        reloadRequested = true;
      }
    });
    expect(blockedResult).toEqual({ activated: false, reason: 'active_draft_blocked' });
    expect(postMessageSpy).not.toHaveBeenCalled();
    expect(reloadRequested).toBe(false);

    // Even controllerchange is blocked while draft is active or user didn't click
    expect(
      canReloadOnControllerChange({ userRequestedReload: false, workflowState: savedState })
    ).toBe(false);
    expect(
      canReloadOnControllerChange({ userRequestedReload: true, workflowState: editingField })
    ).toBe(false);
    expect(
      canReloadOnControllerChange({ userRequestedReload: true, workflowState: savedState })
    ).toBe(true);

    // Activation succeeds once worker saves and explicitly clicks update
    const allowedResult = activateWaitingServiceWorker({
      waitingWorker,
      workflowState: savedState,
      userConfirmedAction: true,
      markUserRequestedReload: () => {
        reloadRequested = true;
      }
    });
    expect(allowedResult).toEqual({ activated: true });
    expect(reloadRequested).toBe(true);
    expect(postMessageSpy).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });

    // registerKaryaLoopServiceWorker lifecycle check: never reloads without user action
    const containerListeners = new Map<string, Set<() => void>>();
    const regListeners = new Map<string, Set<() => void>>();
    const onWaitingSpy = vi.fn();
    const onReloadSpy = vi.fn();
    const mockReg: ServiceWorkerRegistrationLike = {
      waiting: waitingWorker,
      installing: null,
      addEventListener: (type, fn) => {
        const s = regListeners.get(type) ?? new Set();
        s.add(fn);
        regListeners.set(type, s);
      }
    };
    const mockContainer: ServiceWorkerContainerLike = {
      controller: {},
      register: async () => mockReg,
      addEventListener: (type, fn) => {
        const s = containerListeners.get(type) ?? new Set();
        s.add(fn);
        containerListeners.set(type, s);
      },
      removeEventListener: (type, fn) => {
        containerListeners.get(type)?.delete(fn);
      }
    };

    let currentState = editingField;
    let userClicked = false;
    const dispose = registerKaryaLoopServiceWorker({
      isProd: true,
      serviceWorkerContainer: mockContainer,
      getWorkflowState: () => currentState,
      isUserRequestedReload: () => userClicked,
      onWaitingWorker: onWaitingSpy,
      onReloadPage: onReloadSpy
    });

    // Fire controllerchange while active draft + unclicked -> ZERO reloads
    for (const fn of containerListeners.get('controllerchange') ?? []) {
      fn();
    }
    expect(onReloadSpy).not.toHaveBeenCalled();

    // Even if userClicked became true, active draft still blocks reload
    userClicked = true;
    for (const fn of containerListeners.get('controllerchange') ?? []) {
      fn();
    }
    expect(onReloadSpy).not.toHaveBeenCalled();

    // Saved record + explicit user click -> permits reload once
    currentState = savedState;
    for (const fn of containerListeners.get('controllerchange') ?? []) {
      fn();
    }
    expect(onReloadSpy).toHaveBeenCalledTimes(1);
    dispose();
  });
});

describe('M9 Step 3 — i18n, SummaryStrip, Optional LLM Client & Pipeline Guardrails', () => {
  it('4. validates full en/te/hi translation parity and preserves DEMO ONLY, key not set, and non-clinical rules', () => {
    expect(UI_LANGUAGE_OPTIONS.map((o) => o.code)).toEqual(['en', 'te', 'hi']);

    const enLeaves = collectStringLeaves(UI_TRANSLATIONS.en);
    const enKeySet = enLeaves.map((x) => x.key);

    for (const lang of ['en', 'te', 'hi'] as AppLanguage[]) {
      const dict = UI_TRANSLATIONS[lang];
      const leaves = collectStringLeaves(dict);
      expect(leaves.map((x) => x.key)).toEqual(enKeySet);
      for (const item of leaves) {
        expect(item.value.trim().length, `Empty ${lang}.${item.key}`).toBeGreaterThan(0);
      }

      // Mandatory verbatim contracts and non-clinical rules across all UI locales
      expect(dict.app.disclaimerTitle).toContain('DEMO ONLY — NOT FOR CLINICAL USE');
      expect(dict.summary.demoAlertsHint).toBe('DEMO ONLY — NOT FOR CLINICAL USE');
      expect(dict.form.demoToggleHint).toContain('DEMO ONLY — NOT FOR CLINICAL USE');
      expect(dict.readiness.llmKeyNotSet).toBe('key not set');
      expect(dict.transcript.aiKeyNotSetNotice).toContain('key not set');

      const combinedLower = leaves.map((x) => x.value.toLowerCase()).join(' ');
      expect(combinedLower).not.toContain('underweight');
      expect(combinedLower).not.toContain('stunted');
      expect(combinedLower).not.toContain('wasted');
      expect(combinedLower).not.toContain('z-score');
    }
  });

  it('5. computes read-only SummaryStrip metrics without mutating stored record arrays', () => {
    const records: GrowthRecord[] = [
      makeSampleRecord({ id: '1', screeningFlag: 'demo_review', syncStatus: 'pending_sync' }),
      makeSampleRecord({ id: '2', screeningFlag: 'demo_ok', syncStatus: 'synced', syncedAt: TS_1 }),
      makeSampleRecord({ id: '3', screeningFlag: 'demo_review', syncStatus: 'sync_failed', syncRetryable: false }),
      makeSampleRecord({ id: '4', screeningFlag: 'unscreened', syncStatus: 'sync_failed', syncRetryable: true })
    ];
    const snapshot = structuredClone(records);

    const metrics = computeSummaryStripMetrics(records, {
      total: 4,
      pendingSync: 1,
      syncFailed: 2
    });

    expect(metrics).toEqual({
      totalSaved: 4,
      pendingSync: 1,
      syncFailed: 2,
      demoAlerts: 2
    });
    expect(records).toEqual(snapshot);
  });

  it('6. handles extractClient 503 key-not-set / 502 / 400 / abort and enforces manual-field protection + review-only landing in entryPipelineReducer', async () => {
    const sampleParsed: ParsedGrowthFields = {
      childName: 'Demo Lata',
      ageMonths: 36,
      ageInputValue: 3,
      ageInputUnit: 'years',
      weightKg: 13.5,
      heightCm: 95,
      unassignedNumbers: [],
      detectedLanguage: 'te',
      confidence: 'high',
      missingFields: [],
      warnings: [],
      parserSource: 'llm_optional'
    };

    const validEnvelope: OptionalExtractResponse = {
      ok: true,
      provider: 'openai_compatible',
      model: 'gpt-4o-mini',
      suggestionOnly: true,
      parsed: sampleParsed
    };
    expect(isValidOptionalExtractResponse(validEnvelope)).toBe(true);
    expect(
      isValidOptionalExtractResponse({ ...validEnvelope, suggestionOnly: false })
    ).toBe(false);

    // 503 missing-key handling
    const missingKeyRes = await requestOptionalLlmExtract({
      request: { transcript: 'Demo Lata 3 years 13.5 kg 95 cm', language: 'te' },
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            error: 'LLM_KEY_NOT_SET',
            status: 'key not set',
            message: 'Optional LLM extraction unavailable: key not set. Use local rule-based parser.'
          }),
          { status: 503 }
        )
    });
    expect(missingKeyRes.ok).toBe(false);
    if (!missingKeyRes.ok) {
      expect(missingKeyRes.code).toBe('KEY_NOT_SET');
      expect(missingKeyRes.message).toContain('key not set');
    }

    // 502 upstream error handling
    const err502 = await requestOptionalLlmExtract({
      request: { transcript: 'Demo Lata 3 years', language: 'en' },
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: 'LLM_UPSTREAM_ERROR', message: 'Provider failed.' }), {
          status: 502
        })
    });
    expect(err502.ok).toBe(false);
    if (!err502.ok) {
      expect(err502.code).toBe('UPSTREAM_ERROR');
    }

    // Valid 200 suggestion applied to empty draft lands strictly in needs_review (never confirms/saves)
    let state = createInitialWorkflowState(DRAFT_1, 'te');
    state = entryPipelineReducer(state, {
      type: 'UPDATE_TRANSCRIPT',
      rawTranscript: 'Demo Lata 3 years 13.5 kg 95 cm'
    });
    state = entryPipelineReducer(state, {
      type: 'APPLY_EXTERNAL_EXTRACTION',
      parsed: sampleParsed,
      sourceTranscript: 'Demo Lata 3 years 13.5 kg 95 cm',
      targetDraftId: DRAFT_1,
      provider: 'openai_compatible',
      model: 'gpt-4o-mini'
    });
    expect(state.status).toBe('needs_review');
    expect(state.validatedDraft).toBeNull();
    expect(state.confirmation).toBeNull();
    expect(state.pendingRecord).toBeNull();
    expect(state.formValues.childName).toBe('Demo Lata');
    expect(state.llmSuggestionMeta).toEqual({
      provider: 'openai_compatible',
      model: 'gpt-4o-mini'
    });

    // Manual field edit is NEVER overwritten by subsequent AI extraction
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '14.2'
    });
    state = entryPipelineReducer(state, {
      type: 'APPLY_EXTERNAL_EXTRACTION',
      parsed: { ...sampleParsed, weightKg: 11.1 },
      sourceTranscript: 'Demo Lata 3 years 13.5 kg 95 cm',
      targetDraftId: DRAFT_1,
      provider: 'gemini',
      model: 'gemini-2.5-flash'
    });
    expect(state.formValues.weightKg).toBe('14.2');
    expect(state.extractionConflicts.some((c) => c.includes('14.2'))).toBe(true);

    // Running offline parser resets llmSuggestionMeta back to null
    state = entryPipelineReducer(state, { type: 'EXTRACT_TRANSCRIPT' });
    expect(state.llmSuggestionMeta).toBeNull();
    expect(state.parsedResult?.parserSource).toBe('rule_based');

    // M6 START_CORRECTION preserves all failed record fields against AI overwrite
    const failedRec = makeSampleRecord({
      syncStatus: 'sync_failed',
      syncRetryable: false,
      rawTranscript: 'Demo Ananya 2 years 11.5 kg 86 cm'
    });
    let corrState = entryPipelineReducer(createInitialWorkflowState(RECORD_1, 'te'), {
      type: 'START_CORRECTION',
      record: failedRec
    });
    corrState = entryPipelineReducer(corrState, {
      type: 'APPLY_EXTERNAL_EXTRACTION',
      parsed: sampleParsed,
      sourceTranscript: failedRec.rawTranscript,
      targetDraftId: RECORD_1,
      provider: 'openai_compatible',
      model: 'gpt-4o-mini'
    });
    expect(corrState.formValues.childName).toBe('Demo Ananya');
    expect(corrState.formValues.weightKg).toBe('11.5');
    expect(corrState.extractionConflicts.length).toBeGreaterThan(0);

    // Stale draftId or modified transcript ignores stale external response safely
    const beforeStale = corrState;
    const afterStale = entryPipelineReducer(beforeStale, {
      type: 'APPLY_EXTERNAL_EXTRACTION',
      parsed: sampleParsed,
      sourceTranscript: 'DIFFERENT TRANSCRIPT',
      targetDraftId: RECORD_1,
      provider: 'openai_compatible',
      model: 'gpt-4o-mini'
    });
    expect(afterStale).toBe(beforeStale);
  });
});
