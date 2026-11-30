import type {
  ExtractRequestLanguage,
  LlmProviderName,
  OptionalExtractRequest,
  OptionalExtractResponse,
  ParsedGrowthFields
} from '../types/growth';

export const EXTRACT_ENDPOINT = '/api/extract';
export const EXTRACT_CLIENT_TIMEOUT_MS = 10000;

export type ExtractClientFailureCode =
  | 'KEY_NOT_SET'
  | 'INVALID_REQUEST'
  | 'UPSTREAM_ERROR'
  | 'INVALID_RESPONSE'
  | 'NETWORK_ERROR'
  | 'ABORTED';

export type ExtractClientResult =
  | { ok: true; data: OptionalExtractResponse }
  | {
      ok: false;
      code: ExtractClientFailureCode;
      statusCode: number | null;
      message: string;
    };

export interface RequestOptionalLlmExtractOptions {
  request: OptionalExtractRequest;
  endpoint?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isFiniteOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isValidParsedFields(value: unknown): value is ParsedGrowthFields {
  if (!isPlainRecord(value)) {
    return false;
  }

  const validLang =
    value.detectedLanguage === 'en' ||
    value.detectedLanguage === 'te' ||
    value.detectedLanguage === 'hi' ||
    value.detectedLanguage === 'mixed';
  const validConfidence =
    value.confidence === 'high' ||
    value.confidence === 'partial' ||
    value.confidence === 'low';
  const validAgeUnit =
    value.ageInputUnit === null ||
    value.ageInputUnit === 'years' ||
    value.ageInputUnit === 'months';
  const validChildName = value.childName === null || typeof value.childName === 'string';
  const validUnassigned =
    Array.isArray(value.unassignedNumbers) &&
    value.unassignedNumbers.every((n) => typeof n === 'number' && Number.isFinite(n));
  const validMissing =
    Array.isArray(value.missingFields) &&
    value.missingFields.every(
      (k) =>
        k === 'childName' ||
        k === 'ageMonths' ||
        k === 'weightKg' ||
        k === 'heightCm'
    );

  return (
    validChildName &&
    isFiniteOrNull(value.ageMonths) &&
    isFiniteOrNull(value.ageInputValue) &&
    validAgeUnit &&
    isFiniteOrNull(value.weightKg) &&
    isFiniteOrNull(value.heightCm) &&
    validUnassigned &&
    validLang &&
    validConfidence &&
    validMissing &&
    isStringArray(value.warnings) &&
    value.parserSource === 'llm_optional'
  );
}

export function isValidOptionalExtractResponse(
  value: unknown
): value is OptionalExtractResponse {
  if (!isPlainRecord(value)) {
    return false;
  }
  const providerOk: boolean =
    value.provider === 'openai_compatible' || value.provider === 'gemini';
  return (
    value.ok === true &&
    providerOk &&
    typeof value.model === 'string' &&
    value.model.trim().length > 0 &&
    value.suggestionOnly === true &&
    isValidParsedFields(value.parsed)
  );
}

export function formatExtractProviderLabel(provider: LlmProviderName, model: string): string {
  return `${provider} (${model})`;
}

export async function requestOptionalLlmExtract(
  options: RequestOptionalLlmExtractOptions
): Promise<ExtractClientResult> {
  const fetchFn =
    options.fetchImpl ??
    (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

  if (!fetchFn) {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      statusCode: null,
      message: 'Browser fetch API is unavailable; use the local rule-based parser.'
    };
  }

  const endpoint = options.endpoint ?? EXTRACT_ENDPOINT;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : EXTRACT_CLIENT_TIMEOUT_MS;

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      return {
        ok: false,
        code: 'ABORTED',
        statusCode: null,
        message: 'Optional AI extraction request was cancelled.'
      };
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const language: ExtractRequestLanguage = options.request.language;
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      cache: 'no-store',
      body: JSON.stringify({
        transcript: options.request.transcript,
        language
      }),
      signal: controller.signal
    });

    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }

    if (response.status === 503) {
      const errObj = isPlainRecord(body) ? body : {};
      const errCode = typeof errObj.error === 'string' ? errObj.error : '';
      const statusText = typeof errObj.status === 'string' ? errObj.status : '';
      const message =
        typeof errObj.message === 'string' && errObj.message.trim().length > 0
          ? errObj.message
          : 'Optional LLM extraction unavailable: key not set. Use local rule-based parser.';
      return {
        ok: false,
        code:
          errCode === 'LLM_KEY_NOT_SET' || statusText === 'key not set'
            ? 'KEY_NOT_SET'
            : 'UPSTREAM_ERROR',
        statusCode: 503,
        message
      };
    }

    if (response.status === 400) {
      const errObj = isPlainRecord(body) ? body : {};
      const message =
        typeof errObj.message === 'string' && errObj.message.trim().length > 0
          ? errObj.message
          : 'Enter a valid note (1-2000 characters) before calling optional AI extraction.';
      return {
        ok: false,
        code: 'INVALID_REQUEST',
        statusCode: 400,
        message
      };
    }

    if (!response.ok) {
      const errObj = isPlainRecord(body) ? body : {};
      const message =
        typeof errObj.message === 'string' && errObj.message.trim().length > 0
          ? errObj.message
          : `Optional LLM extraction failed (HTTP ${response.status}). Use local rule-based parser.`;
      return {
        ok: false,
        code: 'UPSTREAM_ERROR',
        statusCode: response.status,
        message
      };
    }

    if (!isValidOptionalExtractResponse(body)) {
      return {
        ok: false,
        code: 'INVALID_RESPONSE',
        statusCode: response.status,
        message: 'Optional AI endpoint returned an unexpected response; use local rule-based parser.'
      };
    }

    return { ok: true, data: body };
  } catch {
    if (options.signal?.aborted && !timedOut) {
      return {
        ok: false,
        code: 'ABORTED',
        statusCode: null,
        message: 'Optional AI extraction request was cancelled.'
      };
    }
    if (timedOut) {
      return {
        ok: false,
        code: 'UPSTREAM_ERROR',
        statusCode: null,
        message: 'Optional AI extraction timed out. Use the local rule-based parser instead.'
      };
    }
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      statusCode: null,
      message: 'Backend /api/extract is unreachable offline. Use the local rule-based parser.'
    };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}
