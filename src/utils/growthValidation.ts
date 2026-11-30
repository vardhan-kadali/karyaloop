import {
  AGE_MONTHS_MAX,
  AGE_YEARS_MAX,
  CHILD_NAME_MAX_LENGTH,
  HEIGHT_CM_MAX,
  isValidUuidV4,
  parseStrictUtcMs,
  RAW_TRANSCRIPT_MAX_LENGTH,
  toCanonicalAgeMonths,
  UUID_V4_PATTERN,
  WEIGHT_KG_MAX
} from '../../server/validation/syncValidation';
import type {
  AgeUnit,
  FieldValidationErrors,
  GrowthFieldKey,
  GrowthFormValues
} from '../types/growth';

export {
  AGE_MONTHS_MAX,
  AGE_YEARS_MAX,
  CHILD_NAME_MAX_LENGTH,
  HEIGHT_CM_MAX,
  isValidUuidV4,
  parseStrictUtcMs,
  RAW_TRANSCRIPT_MAX_LENGTH,
  toCanonicalAgeMonths,
  UUID_V4_PATTERN,
  WEIGHT_KG_MAX
};

const POSITIVE_DECIMAL_PATTERN = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; missing: boolean; error: string };

export interface ValidatedFormOutput {
  childName: string;
  ageMonths: number;
  ageInputValue: number;
  ageInputUnit: AgeUnit;
  weightKg: number;
  heightCm: number;
  rawTranscript: string;
}

export interface FormValidationSummary {
  isValid: boolean;
  errors: FieldValidationErrors;
  missingFields: GrowthFieldKey[];
  normalized: ValidatedFormOutput | null;
}

/**
 * Generates a UUID v4 draft identifier using Web/Node crypto when available.
 */
export function createDraftId(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Parses a strictly formatted non-negative decimal string (no units, signs, or exponents).
 */
export function parseDecimalInput(
  raw: string,
  fieldLabel: string
): ValidationResult<number> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, missing: true, error: `${fieldLabel} is required.` };
  }

  if (!POSITIVE_DECIMAL_PATTERN.test(trimmed)) {
    return {
      ok: false,
      missing: false,
      error: `${fieldLabel} must be a positive number (digits and optional decimal only, e.g. 11.5).`
    };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return {
      ok: false,
      missing: false,
      error: `${fieldLabel} must be greater than 0.`
    };
  }

  return { ok: true, value: parsed };
}

export function validateChildName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, missing: true, error: 'Child name is required.' };
  }
  if (trimmed.length > CHILD_NAME_MAX_LENGTH) {
    return {
      ok: false,
      missing: false,
      error: `Child name must be ${CHILD_NAME_MAX_LENGTH} characters or fewer.`
    };
  }
  return { ok: true, value: trimmed };
}

export function validateAgeInput(
  rawValue: string,
  unit: AgeUnit
): ValidationResult<{ ageInputValue: number; ageMonths: number }> {
  const numericResult = parseDecimalInput(rawValue, 'Age');
  if (!numericResult.ok) {
    return numericResult;
  }

  const canonicalResult = toCanonicalAgeMonths(numericResult.value, unit);
  if (!canonicalResult.ok) {
    return canonicalResult;
  }

  return {
    ok: true,
    value: {
      ageInputValue: numericResult.value,
      ageMonths: canonicalResult.value
    }
  };
}

export function validateWeightKg(raw: string): ValidationResult<number> {
  const numericResult = parseDecimalInput(raw, 'Weight (kg)');
  if (!numericResult.ok) {
    return numericResult;
  }
  if (numericResult.value > WEIGHT_KG_MAX) {
    return {
      ok: false,
      missing: false,
      error: `Weight must be ${WEIGHT_KG_MAX} kg or less.`
    };
  }
  return { ok: true, value: numericResult.value };
}

export function validateHeightCm(raw: string): ValidationResult<number> {
  const numericResult = parseDecimalInput(raw, 'Height (cm)');
  if (!numericResult.ok) {
    return numericResult;
  }
  if (numericResult.value > HEIGHT_CM_MAX) {
    return {
      ok: false,
      missing: false,
      error: `Height must be ${HEIGHT_CM_MAX} cm or less.`
    };
  }
  return { ok: true, value: numericResult.value };
}

export function validateRawTranscript(raw: string): ValidationResult<string> {
  if (raw.length > RAW_TRANSCRIPT_MAX_LENGTH) {
    return {
      ok: false,
      missing: false,
      error: `Typed transcript must be ${RAW_TRANSCRIPT_MAX_LENGTH} characters or fewer.`
    };
  }
  return { ok: true, value: raw.trim() };
}

export function validateGrowthFormInput(
  formValues: GrowthFormValues,
  rawTranscript: string
): FormValidationSummary {
  const errors: FieldValidationErrors = {};
  const missingFields: GrowthFieldKey[] = [];

  const nameRes = validateChildName(formValues.childName);
  if (!nameRes.ok) {
    errors.childName = nameRes.error;
    if (nameRes.missing) {
      missingFields.push('childName');
    }
  }

  const ageRes = validateAgeInput(formValues.ageInputValue, formValues.ageInputUnit);
  if (!ageRes.ok) {
    errors.ageMonths = ageRes.error;
    if (ageRes.missing) {
      missingFields.push('ageMonths');
    }
  }

  const weightRes = validateWeightKg(formValues.weightKg);
  if (!weightRes.ok) {
    errors.weightKg = weightRes.error;
    if (weightRes.missing) {
      missingFields.push('weightKg');
    }
  }

  const heightRes = validateHeightCm(formValues.heightCm);
  if (!heightRes.ok) {
    errors.heightCm = heightRes.error;
    if (heightRes.missing) {
      missingFields.push('heightCm');
    }
  }

  const transcriptRes = validateRawTranscript(rawTranscript);
  if (!transcriptRes.ok) {
    errors.rawTranscript = transcriptRes.error;
  }

  if (
    !nameRes.ok ||
    !ageRes.ok ||
    !weightRes.ok ||
    !heightRes.ok ||
    !transcriptRes.ok
  ) {
    return {
      isValid: false,
      errors,
      missingFields,
      normalized: null
    };
  }

  return {
    isValid: true,
    errors: {},
    missingFields: [],
    normalized: {
      childName: nameRes.value,
      ageMonths: ageRes.value.ageMonths,
      ageInputValue: ageRes.value.ageInputValue,
      ageInputUnit: formValues.ageInputUnit,
      weightKg: weightRes.value,
      heightCm: heightRes.value,
      rawTranscript: transcriptRes.value
    }
  };
}
