import { NextFunction, Request, Response, Router } from 'express';
import type { AppLanguage } from '../validation/confirmationRules';
import {
  CHILD_NAME_MAX_LENGTH,
  HEIGHT_CM_MAX,
  isPlainObject,
  RAW_TRANSCRIPT_MAX_LENGTH,
  toCanonicalAgeMonths,
  WEIGHT_KG_MAX,
  type AgeUnit,
  type ApiErrorResponse
} from '../validation/syncValidation';

export type LlmProviderName = 'openai_compatible' | 'gemini';
export type ExtractRequestLanguage = AppLanguage | 'auto';
export type ServerGrowthFieldKey = 'childName' | 'ageMonths' | 'weightKg' | 'heightCm';

export interface ServerParsedGrowthFields {
  childName: string | null;
  ageMonths: number | null;
  ageInputValue: number | null;
  ageInputUnit: AgeUnit | null;
  weightKg: number | null;
  heightCm: number | null;
  unassignedNumbers: number[];
  detectedLanguage: AppLanguage | 'mixed';
  confidence: 'high' | 'partial' | 'low';
  missingFields: ServerGrowthFieldKey[];
  warnings: string[];
  parserSource: 'llm_optional';
}

export interface OptionalExtractRequestPayload {
  transcript: string;
  language: ExtractRequestLanguage;
}

export interface OptionalExtractSuccessResponse {
  ok: true;
  provider: LlmProviderName;
  model: string;
  suggestionOnly: true;
  parsed: ServerParsedGrowthFields;
}

export interface ExtractRouterOptions {
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}

export const DEFAULT_LLM_TIMEOUT_MS = 8000;
export const MIN_LLM_TIMEOUT_MS = 50;
export const MAX_LLM_TIMEOUT_MS = 60000;

export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';

const VALID_EXTRACT_LANGUAGES = new Set<ExtractRequestLanguage>(['en', 'te', 'hi', 'auto']);
const VALID_DETECTED_LANGUAGES = new Set<AppLanguage | 'mixed'>(['en', 'te', 'hi', 'mixed']);

const TELUGU_DIGITS = '౦౧౨౩౪౫౬౭౮౯';
const DEVANAGARI_DIGITS = '०१२३४५६७८९';

const GROUNDED_VERBAL_NUMBERS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  ek: 1,
  'एक': 1,
  do: 2,
  'दो': 2,
  teen: 3,
  'तीन': 3,
  chaar: 4,
  char: 4,
  'चार': 4,
  paanch: 5,
  panch: 5,
  'पांच': 5,
  'पाँच': 5,
  chhah: 6,
  che: 6,
  chhe: 6,
  'छह': 6,
  'छे': 6,
  saat: 7,
  'सात': 7,
  aath: 8,
  ath: 8,
  'आठ': 8,
  nau: 9,
  'नौ': 9,
  das: 10,
  'दस': 10,
  gyarah: 11,
  'ग्यारह': 11,
  barah: 12,
  'बारह': 12,
  terah: 13,
  'तेरह': 13,
  chaudah: 14,
  'चौदह': 14,
  pandrah: 15,
  'पंद्रह': 15,
  solah: 16,
  'सोलह': 16,
  satrah: 17,
  'सत्रह': 17,
  atharah: 18,
  'अठारह': 18,
  unnees: 19,
  unnis: 19,
  'उन्नीस': 19,
  bees: 20,
  'बीस': 20,
  pachchees: 25,
  'पच्चीस': 25,
  tees: 30,
  'तीस': 30,
  chalis: 40,
  chaalis: 40,
  'चालीस': 40,
  pachaas: 50,
  pachas: 50,
  'पचास': 50,
  saath: 60,
  'साठ': 60,
  sattar: 70,
  'सत्तर': 70,
  assi: 80,
  'अस्सी': 80,
  nabbe: 90,
  'नब्बे': 90,
  sau: 100,
  'सौ': 100,
  shunya: 0,
  'शून्य': 0,
  dedh: 1.5,
  'डेढ़': 1.5,
  dhai: 2.5,
  'ढाई': 2.5,
  okati: 1,
  'ఒకటి': 1,
  rendu: 2,
  'రెండు': 2,
  moodu: 3,
  'మూడు': 3,
  nalugu: 4,
  'నాలుగు': 4,
  aidu: 5,
  'ఐదు': 5,
  aaru: 6,
  'ఆరు': 6,
  edu: 7,
  'ఏడు': 7,
  enimidi: 8,
  'ఎనిమిది': 8,
  tommidi: 9,
  'తొమ్మిది': 9,
  padi: 10,
  'పది': 10,
  padakondu: 11,
  'పదకొండు': 11,
  pannendu: 12,
  'పన్నెండు': 12,
  padamoodu: 13,
  'పదమూడు': 13,
  padanalugu: 14,
  'పదునాలుగు': 14,
  padihenu: 15,
  'పదిహేను': 15,
  padahaaru: 16,
  'పదహారు': 16,
  padihedu: 17,
  'పదిహేడు': 17,
  paddhenimidi: 18,
  'పద్దెనిమిది': 18,
  pandommidi: 19,
  'పందొమ్మిది': 19,
  iravai: 20,
  'ఇరవై': 20,
  muppai: 30,
  'ముప్పై': 30,
  nalabhai: 40,
  'నలభై': 40,
  yabhai: 50,
  'యాభై': 50,
  aravai: 60,
  'అరవై': 60,
  debbai: 70,
  'డెబ్బై': 70,
  enabhai: 80,
  'ఎనభై': 80,
  tombhai: 90,
  'తొంభై': 90,
  vanda: 100,
  'వంద': 100,
  okatinara: 1.5,
  'ఒకటిన్నర': 1.5,
  rendunnara: 2.5,
  'రెండున్నర': 2.5,
  moodunnara: 3.5,
  'మూడున్నర': 3.5
};

const EXTRACTION_SYSTEM_PROMPT = [
  'You extract structured child growth measurement suggestions strictly from the provided transcript.',
  'Return ONLY a plain JSON object with keys:',
  'childName (string|null), ageInputValue (number|null), ageInputUnit ("years"|"months"|null),',
  'weightKg (number|null), heightCm (number|null), unassignedNumbers (number[]),',
  'detectedLanguage ("en"|"te"|"hi"|"mixed"), warnings (string[]).',
  'Rules:',
  '- Do NOT guess or assign ambiguous or unlabeled numbers. Put ambiguous numbers from the transcript in unassignedNumbers and leave uncertain fields null.',
  '- Never invent numbers or names not present in the transcript.',
  '- Make NO clinical, medical, or nutritional classification.'
].join('\n');

export type ValidatedExtractRequestResult =
  | { ok: true; value: OptionalExtractRequestPayload }
  | { ok: false; message: string; details: string[] };

export function validateExtractRequest(body: unknown): ValidatedExtractRequestResult {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      message: 'Malformed extraction request body.',
      details: ['Request body must be a plain JSON object.']
    };
  }

  const details: string[] = [];

  if (typeof body.transcript !== 'string') {
    details.push('transcript must be a non-empty string.');
  } else {
    const trimmed = body.transcript.trim();
    if (trimmed.length === 0) {
      details.push('transcript must not be empty or whitespace only.');
    } else if (body.transcript.length > RAW_TRANSCRIPT_MAX_LENGTH) {
      details.push(`transcript must be ${RAW_TRANSCRIPT_MAX_LENGTH} characters or fewer.`);
    }
  }

  if (
    typeof body.language !== 'string' ||
    !VALID_EXTRACT_LANGUAGES.has(body.language as ExtractRequestLanguage)
  ) {
    details.push('language must be "en", "te", "hi", or "auto".');
  }

  if (details.length > 0) {
    return {
      ok: false,
      message: details[0],
      details
    };
  }

  return {
    ok: true,
    value: {
      transcript: (body.transcript as string).trim(),
      language: body.language as ExtractRequestLanguage
    }
  };
}

export interface ResolvedLlmConfig {
  provider: LlmProviderName;
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

export type ResolveLlmConfigResult =
  | { ok: true; value: ResolvedLlmConfig }
  | { ok: false; statusCode: 503; body: ApiErrorResponse };

export function resolveLlmConfig(env: NodeJS.ProcessEnv = process.env): ResolveLlmConfigResult {
  const rawProvider = env.LLM_PROVIDER?.trim().toLowerCase() ?? '';
  let provider: LlmProviderName;
  if (rawProvider === '' || rawProvider === 'openai_compatible') {
    provider = 'openai_compatible';
  } else if (rawProvider === 'gemini') {
    provider = 'gemini';
  } else {
    return {
      ok: false,
      statusCode: 503,
      body: {
        error: 'LLM_PROVIDER_INVALID',
        status: 'invalid provider',
        message:
          'Configured LLM_PROVIDER must be "openai_compatible" or "gemini". Automatic provider switching is disabled.'
      }
    };
  }

  const apiKey = env.LLM_API_KEY?.trim() ?? '';
  if (apiKey.length === 0) {
    return {
      ok: false,
      statusCode: 503,
      body: {
        error: 'LLM_KEY_NOT_SET',
        status: 'key not set',
        message: 'Optional LLM extraction unavailable: key not set. Use local rule-based parser.'
      }
    };
  }

  const rawBaseUrl = env.LLM_BASE_URL?.trim();
  const candidateBaseUrl =
    rawBaseUrl && rawBaseUrl.length > 0
      ? rawBaseUrl
      : provider === 'openai_compatible'
        ? DEFAULT_OPENAI_BASE_URL
        : DEFAULT_GEMINI_BASE_URL;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(candidateBaseUrl);
  } catch {
    return {
      ok: false,
      statusCode: 503,
      body: {
        error: 'LLM_CONFIG_INVALID',
        status: 'invalid config',
        message: 'Configured LLM_BASE_URL is not a valid URL.'
      }
    };
  }

  if (
    (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') ||
    parsedUrl.username.length > 0 ||
    parsedUrl.password.length > 0
  ) {
    return {
      ok: false,
      statusCode: 503,
      body: {
        error: 'LLM_CONFIG_INVALID',
        status: 'invalid config',
        message: 'Configured LLM_BASE_URL must use http(s) without embedded credentials.'
      }
    };
  }

  const baseUrl = candidateBaseUrl.replace(/\/+$/, '');
  const rawModel = env.LLM_MODEL?.trim();
  const model =
    rawModel && rawModel.length > 0
      ? rawModel
      : provider === 'openai_compatible'
        ? DEFAULT_OPENAI_MODEL
        : DEFAULT_GEMINI_MODEL;

  const rawTimeout = env.LLM_TIMEOUT_MS?.trim();
  let timeoutMs = DEFAULT_LLM_TIMEOUT_MS;
  if (rawTimeout && rawTimeout.length > 0) {
    const parsedTimeout = Number(rawTimeout);
    if (!Number.isInteger(parsedTimeout) || parsedTimeout < MIN_LLM_TIMEOUT_MS || parsedTimeout > MAX_LLM_TIMEOUT_MS) {
      return {
        ok: false,
        statusCode: 503,
        body: {
          error: 'LLM_CONFIG_INVALID',
          status: 'invalid config',
          message: `Configured LLM_TIMEOUT_MS must be an integer between ${MIN_LLM_TIMEOUT_MS} and ${MAX_LLM_TIMEOUT_MS} ms.`
        }
      };
    }
    timeoutMs = parsedTimeout;
  }

  return {
    ok: true,
    value: {
      provider,
      apiKey,
      baseUrl,
      model,
      timeoutMs
    }
  };
}

/**
 * Extracts grounded numeric values originating in the transcript (ASCII/Indic digits + simple whole-word tokens)
 * so LLM responses cannot invent fabricated numbers in unassignedNumbers[].
 */
export function extractGroundedTranscriptNumbers(transcript: string): Set<number> {
  let normalized = transcript.normalize('NFKC').normalize('NFC');
  let mapped = '';
  for (const ch of normalized) {
    const teIdx = TELUGU_DIGITS.indexOf(ch);
    if (teIdx !== -1) {
      mapped += String(teIdx);
      continue;
    }
    const devIdx = DEVANAGARI_DIGITS.indexOf(ch);
    if (devIdx !== -1) {
      mapped += String(devIdx);
      continue;
    }
    mapped += ch;
  }

  normalized = mapped.replace(/(\d)\s+(?:point|dot|dashamlav)\s+(\d)/gi, '$1.$2');

  const grounded = new Set<number>();
  const digitMatches = normalized.match(/\d+(?:\.\d+)?|\.\d+/g) ?? [];
  for (const rawNum of digitMatches) {
    const parsed = Number(rawNum);
    if (Number.isFinite(parsed)) {
      grounded.add(parsed);
    }
  }

  const tokens = normalized.toLowerCase().split(/[\s,;:|/()[\]{}"'`?!।]+/);
  for (const token of tokens) {
    if (token in GROUNDED_VERBAL_NUMBERS) {
      grounded.add(GROUNDED_VERBAL_NUMBERS[token]);
    }
  }

  return grounded;
}

export function parseJsonObjectFromModelText(
  rawText: string
): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const fenceMatch = /^```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?```$/i.exec(trimmed);
  const jsonCandidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    const parsed: unknown = JSON.parse(jsonCandidate);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isGroundedNumberMatch(num: number, grounded: ReadonlySet<number>): boolean {
  for (const item of grounded) {
    if (Math.abs(item - num) < 1e-6) {
      return true;
    }
  }
  return false;
}

/**
 * Validates and normalizes an untrusted LLM extraction suggestion using strict KaryaLoop rules:
 * - Never clamps invalid values into valid ranges (rejects invalid suggestions with explicit warnings)
 * - Never guesses ambiguous/unitless age or measurement numbers
 * - Never permits invented unassigned numbers absent from the transcript
 */
export function normalizeAndValidateLlmSuggestion(
  rawSuggestion: Record<string, unknown>,
  transcript: string,
  requestedLanguage: ExtractRequestLanguage
): ServerParsedGrowthFields {
  const warnings: string[] = [];
  if (Array.isArray(rawSuggestion.warnings)) {
    for (const item of rawSuggestion.warnings) {
      if (typeof item === 'string' && item.trim().length > 0 && warnings.length < 10) {
        warnings.push(item.trim().slice(0, 200));
      }
    }
  }

  const groundedNumbers = extractGroundedTranscriptNumbers(transcript);
  const validUnassigned: number[] = [];
  const pushUniqueUnassigned = (num: number) => {
    if (!validUnassigned.some((existing) => Math.abs(existing - num) < 1e-6)) {
      validUnassigned.push(num);
    }
  };

  // 1. childName: strictly 1..80 chars after NFKC + trim, never truncated
  let childName: string | null = null;
  if (rawSuggestion.childName !== undefined && rawSuggestion.childName !== null) {
    if (typeof rawSuggestion.childName !== 'string') {
      warnings.push('Rejected invalid LLM childName suggestion: expected a string.');
    } else {
      const normalizedName = rawSuggestion.childName.normalize('NFKC').trim();
      if (normalizedName.length > CHILD_NAME_MAX_LENGTH) {
        warnings.push(
          `Rejected invalid LLM childName suggestion: exceeds ${CHILD_NAME_MAX_LENGTH} characters.`
        );
      } else if (normalizedName.length > 0) {
        childName = normalizedName;
      }
    }
  }

  // 2. Age: strict finite positive number + explicit 'years' | 'months' + canonical bounds, never clamped
  let ageMonths: number | null = null;
  let ageInputValue: number | null = null;
  let ageInputUnit: AgeUnit | null = null;

  const hasRawAgeVal =
    rawSuggestion.ageInputValue !== undefined && rawSuggestion.ageInputValue !== null;
  const hasRawAgeUnit =
    rawSuggestion.ageInputUnit !== undefined && rawSuggestion.ageInputUnit !== null;
  const hasRawAgeMonths =
    rawSuggestion.ageMonths !== undefined && rawSuggestion.ageMonths !== null;

  if (hasRawAgeVal || hasRawAgeUnit || hasRawAgeMonths) {
    if (
      typeof rawSuggestion.ageInputValue === 'number' &&
      Number.isFinite(rawSuggestion.ageInputValue) &&
      (rawSuggestion.ageInputUnit === 'years' || rawSuggestion.ageInputUnit === 'months')
    ) {
      const candidateVal = rawSuggestion.ageInputValue;
      const candidateUnit = rawSuggestion.ageInputUnit;
      const ageConv = toCanonicalAgeMonths(candidateVal, candidateUnit);
      if (!ageConv.ok) {
        warnings.push(`Rejected invalid LLM age suggestion: ${ageConv.error}`);
      } else if (
        hasRawAgeMonths &&
        (typeof rawSuggestion.ageMonths !== 'number' ||
          !Number.isFinite(rawSuggestion.ageMonths) ||
          Math.abs(rawSuggestion.ageMonths - ageConv.value) > 0.5)
      ) {
        warnings.push(
          'Rejected inconsistent LLM age suggestion because canonical ageMonths did not match entered unit conversion.'
        );
      } else {
        ageInputValue = candidateVal;
        ageInputUnit = candidateUnit;
        ageMonths = ageConv.value;
      }
    } else if (hasRawAgeUnit && !hasRawAgeVal) {
      warnings.push('Ignored LLM ageInputUnit suggestion without numeric ageInputValue.');
    } else {
      const rawAmbiguousNum =
        typeof rawSuggestion.ageInputValue === 'number' && Number.isFinite(rawSuggestion.ageInputValue)
          ? rawSuggestion.ageInputValue
          : typeof rawSuggestion.ageMonths === 'number' && Number.isFinite(rawSuggestion.ageMonths)
            ? rawSuggestion.ageMonths
            : null;
      if (rawAmbiguousNum !== null && rawAmbiguousNum > 0 && isGroundedNumberMatch(rawAmbiguousNum, groundedNumbers)) {
        pushUniqueUnassigned(rawAmbiguousNum);
      }
      warnings.push(
        'Rejected ambiguous or invalid LLM age suggestion (requires finite ageInputValue > 0 and unit "years" or "months").'
      );
    }
  }

  // 3. Weight: strict finite 0 < weightKg <= 100, never clamped
  let weightKg: number | null = null;
  if (rawSuggestion.weightKg !== undefined && rawSuggestion.weightKg !== null) {
    if (
      typeof rawSuggestion.weightKg === 'number' &&
      Number.isFinite(rawSuggestion.weightKg) &&
      rawSuggestion.weightKg > 0 &&
      rawSuggestion.weightKg <= WEIGHT_KG_MAX
    ) {
      weightKg = rawSuggestion.weightKg;
    } else {
      warnings.push(
        `Rejected invalid LLM weightKg suggestion: must be a finite number > 0 and <= ${WEIGHT_KG_MAX} kg.`
      );
    }
  }

  // 4. Height: strict finite 0 < heightCm <= 220, never clamped
  let heightCm: number | null = null;
  if (rawSuggestion.heightCm !== undefined && rawSuggestion.heightCm !== null) {
    if (
      typeof rawSuggestion.heightCm === 'number' &&
      Number.isFinite(rawSuggestion.heightCm) &&
      rawSuggestion.heightCm > 0 &&
      rawSuggestion.heightCm <= HEIGHT_CM_MAX
    ) {
      heightCm = rawSuggestion.heightCm;
    } else {
      warnings.push(
        `Rejected invalid LLM heightCm suggestion: must be a finite number > 0 and <= ${HEIGHT_CM_MAX} cm.`
      );
    }
  }

  // 5. unassignedNumbers: strictly finite numbers grounded in the actual transcript (never invented)
  let droppedUngroundedCount = 0;
  if (rawSuggestion.unassignedNumbers !== undefined && rawSuggestion.unassignedNumbers !== null) {
    if (!Array.isArray(rawSuggestion.unassignedNumbers)) {
      warnings.push('Ignored invalid LLM unassignedNumbers field (expected array of numbers).');
    } else {
      for (const candidate of rawSuggestion.unassignedNumbers) {
        if (typeof candidate !== 'number' || !Number.isFinite(candidate)) {
          droppedUngroundedCount += 1;
          continue;
        }
        if (!isGroundedNumberMatch(candidate, groundedNumbers)) {
          droppedUngroundedCount += 1;
          continue;
        }
        pushUniqueUnassigned(candidate);
      }
    }
  }
  if (droppedUngroundedCount > 0) {
    warnings.push(
      'Ignored hallucinated or non-finite LLM unassignedNumber(s) absent from transcript.'
    );
  }
  if (validUnassigned.length > 0) {
    warnings.push(
      `Unlabeled number(s) require explicit worker review: ${validUnassigned.join(', ')}.`
    );
  }

  const missingFields: ServerGrowthFieldKey[] = [];
  if (childName === null) missingFields.push('childName');
  if (ageMonths === null) missingFields.push('ageMonths');
  if (weightKg === null) missingFields.push('weightKg');
  if (heightCm === null) missingFields.push('heightCm');

  const detectedLanguage: AppLanguage | 'mixed' =
    typeof rawSuggestion.detectedLanguage === 'string' &&
    VALID_DETECTED_LANGUAGES.has(rawSuggestion.detectedLanguage as AppLanguage | 'mixed')
      ? (rawSuggestion.detectedLanguage as AppLanguage | 'mixed')
      : requestedLanguage === 'auto'
        ? 'mixed'
        : requestedLanguage;

  const presentCount = 4 - missingFields.length;
  const confidence: ServerParsedGrowthFields['confidence'] =
    presentCount === 4 && validUnassigned.length === 0 && warnings.length === 0
      ? 'high'
      : presentCount >= 2
        ? 'partial'
        : 'low';

  return {
    childName,
    ageMonths,
    ageInputValue,
    ageInputUnit,
    weightKg,
    heightCm,
    unassignedNumbers: validUnassigned,
    detectedLanguage,
    confidence,
    missingFields,
    warnings,
    parserSource: 'llm_optional'
  };
}

type ProviderCallResult =
  | { ok: true; suggestion: Record<string, unknown> }
  | { ok: false; message: string };

async function callOpenAiCompatibleProvider(
  config: ResolvedLlmConfig,
  payload: OptionalExtractRequestPayload,
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<ProviderCallResult> {
  const endpoint = `${config.baseUrl}/chat/completions`;
  const response = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
        {
          role: 'user',
          content: JSON.stringify({
            languageHint: payload.language,
            transcript: payload.transcript
          })
        }
      ]
    }),
    signal
  });

  if (!response.ok) {
    return {
      ok: false,
      message: `Configured openai_compatible provider returned HTTP ${response.status}. Use local rule-based parser.`
    };
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      message: 'Configured openai_compatible provider returned invalid JSON.'
    };
  }

  if (!isPlainObject(data) || !Array.isArray(data.choices) || data.choices.length === 0) {
    return {
      ok: false,
      message: 'Configured openai_compatible provider returned an unexpected response envelope.'
    };
  }

  const firstChoice = data.choices[0];
  const rawContent =
    isPlainObject(firstChoice) &&
    isPlainObject(firstChoice.message) &&
    typeof firstChoice.message.content === 'string'
      ? firstChoice.message.content
      : null;

  if (!rawContent) {
    return {
      ok: false,
      message: 'Configured openai_compatible provider returned empty extraction content.'
    };
  }

  const parsedObject = parseJsonObjectFromModelText(rawContent);
  if (!parsedObject) {
    return {
      ok: false,
      message: 'Configured openai_compatible provider output was not a valid JSON object.'
    };
  }

  return { ok: true, suggestion: parsedObject };
}

async function callGeminiProvider(
  config: ResolvedLlmConfig,
  payload: OptionalExtractRequestPayload,
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<ProviderCallResult> {
  const endpoint = `${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent`;
  const response = await fetchFn(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-goog-api-key': config.apiKey
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: EXTRACTION_SYSTEM_PROMPT }]
      },
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: JSON.stringify({
                languageHint: payload.language,
                transcript: payload.transcript
              })
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json'
      }
    }),
    signal
  });

  if (!response.ok) {
    return {
      ok: false,
      message: `Configured gemini provider returned HTTP ${response.status}. Use local rule-based parser.`
    };
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    return {
      ok: false,
      message: 'Configured gemini provider returned invalid JSON.'
    };
  }

  if (!isPlainObject(data) || !Array.isArray(data.candidates) || data.candidates.length === 0) {
    return {
      ok: false,
      message: 'Configured gemini provider returned an unexpected response envelope.'
    };
  }

  const firstCandidate = data.candidates[0];
  const parts =
    isPlainObject(firstCandidate) &&
    isPlainObject(firstCandidate.content) &&
    Array.isArray(firstCandidate.content.parts)
      ? firstCandidate.content.parts
      : [];

  const textParts: string[] = [];
  for (const part of parts) {
    if (isPlainObject(part) && typeof part.text === 'string') {
      textParts.push(part.text);
    }
  }
  const combinedText = textParts.join('\n').trim();
  if (combinedText.length === 0) {
    return {
      ok: false,
      message: 'Configured gemini provider returned empty extraction content.'
    };
  }

  const parsedObject = parseJsonObjectFromModelText(combinedText);
  if (!parsedObject) {
    return {
      ok: false,
      message: 'Configured gemini provider output was not a valid JSON object.'
    };
  }

  return { ok: true, suggestion: parsedObject };
}

async function executeConfiguredExtraction(
  config: ResolvedLlmConfig,
  payload: OptionalExtractRequestPayload,
  fetchFn: typeof fetch
): Promise<ProviderCallResult> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, config.timeoutMs);

  try {
    if (config.provider === 'openai_compatible') {
      return await callOpenAiCompatibleProvider(config, payload, fetchFn, controller.signal);
    }
    return await callGeminiProvider(config, payload, fetchFn, controller.signal);
  } catch {
    if (timedOut) {
      return {
        ok: false,
        message: `Configured ${config.provider} provider timed out after ${config.timeoutMs}ms. Use local rule-based parser.`
      };
    }
    return {
      ok: false,
      message: `Network error contacting configured ${config.provider} provider. Use local rule-based parser.`
    };
  } finally {
    clearTimeout(timer);
  }
}

export function createExtractRouter(options: ExtractRouterOptions = {}): Router {
  const router = Router();
  const fetchFn =
    options.fetchImpl ??
    (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

  router.post('/extract', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const reqCheck = validateExtractRequest(req.body);
      if (!reqCheck.ok) {
        const errBody: ApiErrorResponse = {
          error: 'INVALID_REQUEST',
          message: reqCheck.message,
          details: reqCheck.details
        };
        res.status(400).json(errBody);
        return;
      }

      const envSource = options.env ?? process.env;
      const configRes = resolveLlmConfig(envSource);
      if (!configRes.ok) {
        res.status(configRes.statusCode).json(configRes.body);
        return;
      }

      if (!fetchFn) {
        const errBody: ApiErrorResponse = {
          error: 'LLM_UPSTREAM_ERROR',
          message: 'Server HTTP fetch client is unavailable; use local rule-based parser.'
        };
        res.status(502).json(errBody);
        return;
      }

      const providerResult = await executeConfiguredExtraction(
        configRes.value,
        reqCheck.value,
        fetchFn
      );
      if (!providerResult.ok) {
        const errBody: ApiErrorResponse = {
          error: 'LLM_UPSTREAM_ERROR',
          message: providerResult.message
        };
        res.status(502).json(errBody);
        return;
      }

      const parsed = normalizeAndValidateLlmSuggestion(
        providerResult.suggestion,
        reqCheck.value.transcript,
        reqCheck.value.language
      );

      const okBody: OptionalExtractSuccessResponse = {
        ok: true,
        provider: configRes.value.provider,
        model: configRes.value.model,
        suggestionOnly: true,
        parsed
      };
      res.status(200).json(okBody);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
