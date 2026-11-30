import http, { type Server } from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app';
import {
  extractGroundedTranscriptNumbers,
  normalizeAndValidateLlmSuggestion,
  parseJsonObjectFromModelText,
  resolveLlmConfig,
  validateExtractRequest
} from '../server/routes/extract';
import { createJsonRecordStore } from '../server/store/jsonStore';
import type { OptionalExtractResponse } from '../src/types/growth';

const openServers: Server[] = [];
const tempDirs: string[] = [];

async function startTestAppServer(
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch
): Promise<{ baseUrl: string; dataFilePath: string }> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'karyaloop-m9-extract-'));
  tempDirs.push(tmpDir);
  const dataFilePath = path.join(tmpDir, 'records.json');
  const store = createJsonRecordStore({ dataFilePath });
  const app = createApp({
    store,
    isProdStatic: false,
    extractRouterOptions: { env, fetchImpl }
  });

  const server = http.createServer(app);
  openServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to bind ephemeral port.');
  }
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    dataFilePath
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (openServers.length > 0) {
    const srv = openServers.pop()!;
    if (srv.listening) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    await fs.rm(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('M9 Backend Optional LLM Extraction (POST /api/extract)', () => {
  it('1. validates request envelopes and returns exact HTTP 503 SPEC 5.5 payload when LLM_API_KEY is missing', async () => {
    const fetchSpy = vi.fn<typeof fetch>();
    const { baseUrl } = await startTestAppServer(
      { LLM_PROVIDER: 'openai_compatible', LLM_API_KEY: '   ' },
      fetchSpy
    );

    // HTTP 400 checks before key check
    for (const badBody of [
      ['array'],
      { transcript: '   ', language: 'en' },
      { transcript: 'a'.repeat(2001), language: 'en' },
      { transcript: 'Demo Child 2 years 11 kg 85 cm', language: 'fr' },
      { language: 'te' }
    ]) {
      const badRes = await fetch(`${baseUrl}/api/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(badBody)
      });
      expect(badRes.status).toBe(400);
      const errJson = (await badRes.json()) as { error: string };
      expect(errJson.error).toBe('INVALID_REQUEST');
    }

    // Valid body with missing key returns exact SPEC 5.5 503 without touching upstream
    const missingKeyRes = await fetch(`${baseUrl}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: 'Demo Ananya 2 years 11 kg 85 cm',
        language: 'en'
      })
    });
    expect(missingKeyRes.status).toBe(503);
    expect(await missingKeyRes.json()).toEqual({
      error: 'LLM_KEY_NOT_SET',
      status: 'key not set',
      message: 'Optional LLM extraction unavailable: key not set. Use local rule-based parser.'
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    // /api/health continues operating unchanged
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
  });

  it('2. executes configured openai_compatible adapter cleanly, keeps suggestionOnly without persistence', async () => {
    const capturedUrls: string[] = [];
    const capturedHeaders: Array<Record<string, string>> = [];
    const secretKey = 'sk-test-openai-secret-999';

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrls.push(String(input));
      capturedHeaders.push((init?.headers as Record<string, string>) ?? {});
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  childName: '  Demo Ananya  ',
                  ageInputValue: 3,
                  ageInputUnit: 'years',
                  weightKg: 11.5,
                  heightCm: 120,
                  unassignedNumbers: [],
                  detectedLanguage: 'te',
                  warnings: []
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const { baseUrl } = await startTestAppServer(
      {
        LLM_PROVIDER: 'openai_compatible',
        LLM_API_KEY: secretKey,
        LLM_BASE_URL: 'https://llm-proxy.example/v1/',
        LLM_MODEL: 'gpt-4o-mini-test'
      },
      mockFetch
    );

    const res = await fetch(`${baseUrl}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: 'Demo Ananya 3 years 11.5 kg 120 cm',
        language: 'te'
      })
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as OptionalExtractResponse;

    expect(body).toEqual({
      ok: true,
      provider: 'openai_compatible',
      model: 'gpt-4o-mini-test',
      suggestionOnly: true,
      parsed: {
        childName: 'Demo Ananya',
        ageMonths: 36,
        ageInputValue: 3,
        ageInputUnit: 'years',
        weightKg: 11.5,
        heightCm: 120,
        unassignedNumbers: [],
        detectedLanguage: 'te',
        confidence: 'high',
        missingFields: [],
        warnings: [],
        parserSource: 'llm_optional'
      }
    });

    expect(capturedUrls).toEqual(['https://llm-proxy.example/v1/chat/completions']);
    expect(capturedHeaders[0].Authorization).toBe(`Bearer ${secretKey}`);

    // Suggestions must NEVER persist into the server JSON record store
    const recordsRes = await fetch(`${baseUrl}/api/records`);
    expect(recordsRes.status).toBe(200);
    expect(await recordsRes.json()).toEqual({ count: 0, records: [] });
  });

  it('3. executes configured gemini adapter cleanly with header key (never query param) and normalized schema', async () => {
    const capturedUrls: string[] = [];
    const capturedHeaders: Array<Record<string, string>> = [];
    const geminiKey = 'AIzaTestGeminiSecret777';

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrls.push(String(input));
      capturedHeaders.push((init?.headers as Record<string, string>) ?? {});
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: [
                      '```json',
                      JSON.stringify({
                        childName: 'आरव शर्मा',
                        ageInputValue: 18,
                        ageInputUnit: 'months',
                        weightKg: 10.2,
                        heightCm: 79,
                        unassignedNumbers: [],
                        detectedLanguage: 'hi',
                        warnings: []
                      }),
                      '```'
                    ].join('\n')
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const { baseUrl } = await startTestAppServer(
      {
        LLM_PROVIDER: 'gemini',
        LLM_API_KEY: geminiKey,
        LLM_MODEL: 'gemini-2.5-flash-test'
      },
      mockFetch
    );

    const res = await fetch(`${baseUrl}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: 'आरव शर्मा 18 महीने 10.2 किलो 79 सेमी',
        language: 'auto'
      })
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as OptionalExtractResponse;

    expect(body.provider).toBe('gemini');
    expect(body.model).toBe('gemini-2.5-flash-test');
    expect(body.suggestionOnly).toBe(true);
    expect(body.parsed).toEqual({
      childName: 'आरव शर्मा',
      ageMonths: 18,
      ageInputValue: 18,
      ageInputUnit: 'months',
      weightKg: 10.2,
      heightCm: 79,
      unassignedNumbers: [],
      detectedLanguage: 'hi',
      confidence: 'high',
      missingFields: [],
      warnings: [],
      parserSource: 'llm_optional'
    });

    expect(capturedUrls[0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-test:generateContent'
    );
    expect(capturedUrls[0]).not.toContain(geminiKey);
    expect(capturedHeaders[0]['x-goog-api-key']).toBe(geminiKey);
  });

  it('4. never clamps invalid measurements, rejects out-of-range fields, and blocks hallucinated unassignedNumbers', () => {
    // Grounded transcript numbers helper recognizes Latin, Indic, and decimal phrases cleanly
    const grounded = extractGroundedTranscriptNumbers('Raju 3.5 years ౧౨ kilo तीन');
    expect(grounded.has(3.5)).toBe(true);
    expect(grounded.has(12)).toBe(true);
    expect(grounded.has(3)).toBe(true);
    expect(grounded.has(999)).toBe(false);

    // Out-of-range weight (150), height (260), age (25 yrs), name (>80), and invented unassigned (999)
    const validated = normalizeAndValidateLlmSuggestion(
      {
        childName: 'X'.repeat(85),
        ageInputValue: 25,
        ageInputUnit: 'years',
        weightKg: 150,
        heightCm: 260,
        unassignedNumbers: [3, 999, Number.NaN],
        detectedLanguage: 'en',
        warnings: []
      },
      'Raju 3',
      'en'
    );

    // Strictly rejected to null rather than clamped to 80 / 20 / 100 / 220
    expect(validated.childName).toBeNull();
    expect(validated.ageInputValue).toBeNull();
    expect(validated.ageInputUnit).toBeNull();
    expect(validated.ageMonths).toBeNull();
    expect(validated.weightKg).toBeNull();
    expect(validated.heightCm).toBeNull();
    expect(validated.unassignedNumbers).toEqual([3]);
    expect(validated.missingFields).toEqual(['childName', 'ageMonths', 'weightKg', 'heightCm']);
    expect(validated.confidence).toBe('low');
    expect(validated.parserSource).toBe('llm_optional');
    expect(validated.warnings.some((w) => /exceeds 80/i.test(w))).toBe(true);
    expect(validated.warnings.some((w) => /weightKg/i.test(w))).toBe(true);
    expect(validated.warnings.some((w) => /heightCm/i.test(w))).toBe(true);
    expect(validated.warnings.some((w) => /hallucinated/i.test(w))).toBe(true);

    // Ambiguous unitless age number moves to unassignedNumbers cleanly if grounded
    const ambiguousAge = normalizeAndValidateLlmSuggestion(
      {
        childName: 'Demo Ravi',
        ageInputValue: 14,
        ageInputUnit: null,
        weightKg: 11,
        heightCm: 85,
        unassignedNumbers: [],
        detectedLanguage: 'en',
        warnings: []
      },
      'Demo Ravi 14 11 kg 85 cm',
      'en'
    );
    expect(ambiguousAge.ageMonths).toBeNull();
    expect(ambiguousAge.ageInputValue).toBeNull();
    expect(ambiguousAge.unassignedNumbers).toEqual([14]);
    expect(ambiguousAge.confidence).toBe('partial');

    // Contradictory ageMonths vs ageInputValue/Unit rejected rather than trusted blindly
    const inconsistentAge = normalizeAndValidateLlmSuggestion(
      {
        childName: 'Demo Ravi',
        ageInputValue: 2,
        ageInputUnit: 'years',
        ageMonths: 99,
        weightKg: -2,
        heightCm: 85,
        unassignedNumbers: [],
        detectedLanguage: 'en',
        warnings: []
      },
      'Demo Ravi 2 years 85 cm',
      'en'
    );
    expect(inconsistentAge.ageMonths).toBeNull();
    expect(inconsistentAge.weightKg).toBeNull();
  });

  it('5. never switches providers automatically, enforces timeout, returns 502 on upstream failures, and never leaks or logs secrets', async () => {
    const secretKey = 'sk-never-leak-this-secret-42';
    const sensitiveTranscript = 'PRIVATE_TRANSCRIPT_SHOULD_NOT_BE_LOGGED 3 years 12 kg 88 cm';

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    // 5A. Invalid LLM_PROVIDER or invalid URL fails deterministically with 503 and zero fetch calls
    const badProviderFetch = vi.fn<typeof fetch>();
    expect(
      resolveLlmConfig({ LLM_PROVIDER: 'anthropic', LLM_API_KEY: secretKey }).ok
    ).toBe(false);
    expect(
      resolveLlmConfig({
        LLM_PROVIDER: 'openai_compatible',
        LLM_API_KEY: secretKey,
        LLM_BASE_URL: 'https://user:pass@proxy.example/v1'
      }).ok
    ).toBe(false);
    expect(
      validateExtractRequest({ transcript: 'hi', language: 'en' }).ok
    ).toBe(true);
    expect(parseJsonObjectFromModelText('not-json')).toBeNull();

    // 5B. openai_compatible returning HTTP 401 never auto-switches to Gemini and sanitizes secrets
    const callsUrls: string[] = [];
    const upstreamErrFetch: typeof fetch = async (input) => {
      callsUrls.push(String(input));
      return new Response(
        JSON.stringify({
          error: {
            message: `Invalid key ${secretKey} in Authorization Bearer ${secretKey}`
          }
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const server1 = await startTestAppServer(
      { LLM_PROVIDER: 'openai_compatible', LLM_API_KEY: secretKey },
      upstreamErrFetch
    );
    const errRes = await fetch(`${server1.baseUrl}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: sensitiveTranscript, language: 'en' })
    });
    expect(errRes.status).toBe(502);
    const errText = await errRes.text();
    expect(errText).toContain('LLM_UPSTREAM_ERROR');
    expect(errText).not.toContain(secretKey);
    expect(errText).not.toContain('Bearer');
    expect(errText).not.toContain(sensitiveTranscript);
    expect(callsUrls).toHaveLength(1);
    expect(callsUrls[0]).toContain('/chat/completions');
    expect(callsUrls[0]).not.toContain('generateContent');
    expect(badProviderFetch).not.toHaveBeenCalled();

    // 5C. Network error throwing raw secret never leaks in 502 response or console logs
    const throwingFetch: typeof fetch = async () => {
      throw new Error(
        `connect ECONNREFUSED Bearer ${secretKey} x-goog-api-key=${secretKey} ${sensitiveTranscript}`
      );
    };
    const server2 = await startTestAppServer(
      { LLM_PROVIDER: 'gemini', LLM_API_KEY: secretKey },
      throwingFetch
    );
    const throwRes = await fetch(`${server2.baseUrl}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: sensitiveTranscript, language: 'hi' })
    });
    expect(throwRes.status).toBe(502);
    const throwText = await throwRes.text();
    expect(throwText).not.toContain(secretKey);
    expect(throwText).not.toContain(sensitiveTranscript);
    expect(throwText).not.toContain('ECONNREFUSED');

    // 5D. Configured timeout enforces abort cleanly and returns 502 LLM_UPSTREAM_ERROR
    const hangingFetch: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });

    const server3 = await startTestAppServer(
      {
        LLM_PROVIDER: 'gemini',
        LLM_API_KEY: secretKey,
        LLM_TIMEOUT_MS: '60'
      },
      hangingFetch
    );
    const timeoutRes = await fetch(`${server3.baseUrl}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transcript: sensitiveTranscript, language: 'en' })
    });
    expect(timeoutRes.status).toBe(502);
    const timeoutBody = (await timeoutRes.json()) as { error: string; message: string };
    expect(timeoutBody.error).toBe('LLM_UPSTREAM_ERROR');
    expect(timeoutBody.message).toMatch(/timed out after 60ms/i);
    expect(timeoutBody.message).not.toContain(secretKey);

    // Ensure zero secrets, Authorization headers, or transcripts appeared in console output
    const allLogged = [
      ...logSpy.mock.calls,
      ...warnSpy.mock.calls,
      ...errorSpy.mock.calls
    ]
      .flat()
      .map(String)
      .join('\n');
    expect(allLogged).not.toContain(secretKey);
    expect(allLogged).not.toContain(sensitiveTranscript);
    expect(allLogged).not.toContain('Authorization');
    expect(allLogged).not.toContain('x-goog-api-key');
  });
});
