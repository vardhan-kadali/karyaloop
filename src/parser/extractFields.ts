import type {
  AgeUnit,
  AppLanguage,
  GrowthFieldKey,
  ParsedGrowthFields
} from '../types/growth';
import {
  CHILD_NAME_MAX_LENGTH,
  HEIGHT_CM_MAX,
  RAW_TRANSCRIPT_MAX_LENGTH,
  toCanonicalAgeMonths,
  WEIGHT_KG_MAX
} from '../utils/growthValidation';
import {
  formatChildNameScriptPreserving,
  type NormalizedToken,
  tokenizeTranscript
} from './normalize';
import { type NumberTokenSpan, scanNumberSpans } from './numbers';

// Age cues (SPEC.md 3.3.1)
const MONTHS_UNIT_CUES = new Set([
  'month',
  'months',
  'mo',
  'mos',
  'nela',
  'nelalu',
  'నెల',
  'నెలలు',
  'mahina',
  'mahine',
  'महीना',
  'महीने'
]);

const YEARS_UNIT_CUES = new Set([
  'year',
  'years',
  'yr',
  'yrs',
  'y',
  'samvatsaram',
  'samvatsaralu',
  'yellu',
  'సంవత్సరం',
  'సంవత్సరాలు',
  'ఏళ్ళు',
  'saal',
  'varsh',
  'साल',
  'वर्ष'
]);

// Generic age labels default to 'years' when no explicit unit accompanies the number (SPEC.md 3.3.1)
const AGE_LABEL_CUES = new Set(['age', 'vayasu', 'వయసు', 'उम्र']);

// Weight cues (SPEC.md 3.3.2 — English 'weight' excluded per SPEC / Decision #2)
const KG_CUES = new Set([
  'kg',
  'kgs',
  'kilo',
  'kilos',
  'kilogram',
  'kilograms',
  'కిలో',
  'కిలోలు',
  'కేజీ',
  'బరువు',
  'baruvu',
  'wajan',
  'vajan',
  'वजन',
  'किग्रा',
  'किलो'
]);

const GRAMS_CUES = new Set([
  'g',
  'gm',
  'gms',
  'gram',
  'grams',
  'గ్రాములు',
  'ग्राम'
]);

// Height cues (SPEC.md 3.3.3)
const CM_CUES = new Set([
  'cm',
  'cms',
  'centimeter',
  'centimeters',
  'సెంటీమీటర్లు',
  'సెంమీ',
  'ఎత్తు',
  'etthu',
  'height',
  'lambai',
  'kad',
  'ऊंचाई',
  'लंबाई',
  'सेमी'
]);

const METERS_CUES = new Set(['m', 'meter', 'meters']);

// Name cues and boundary words (SPEC.md 3.3.4)
const NAME_CUES = new Set(['name', 'peru', 'పేరు', 'naam', 'नाम']);
const NAME_FILLER_WORDS = new Set(['child', 'baby', 'papa', 'pillavaadu', 'bachcha']);
const NAME_CONNECTORS = new Set(['is', 'ka', 'ki', 'ke', ':', '-', '=']);

const SINGLE_LETTER_UNITS = new Set(['y', 'g', 'm']);

const FIELD_LABEL_WORDS = new Set([
  ...AGE_LABEL_CUES,
  'బరువు',
  'baruvu',
  'wajan',
  'vajan',
  'वजन',
  'ఎత్తు',
  'etthu',
  'height',
  'lambai',
  'kad',
  'ऊंचाई',
  'लंबाई'
]);

const UNIT_ONLY_WORDS = new Set(
  [
    ...MONTHS_UNIT_CUES,
    ...YEARS_UNIT_CUES,
    ...GRAMS_CUES,
    ...METERS_CUES,
    'kg',
    'kgs',
    'kilo',
    'kilos',
    'kilogram',
    'kilograms',
    'కిలో',
    'కిలోలు',
    'కేజీ',
    'किग्रा',
    'किलो',
    'cm',
    'cms',
    'centimeter',
    'centimeters',
    'సెంటీమీటర్లు',
    'సెంమీ',
    'सेमी'
  ].filter((w) => !SINGLE_LETTER_UNITS.has(w))
);

const ALL_FIELD_STOP_WORDS = new Set(
  [
    ...MONTHS_UNIT_CUES,
    ...YEARS_UNIT_CUES,
    ...AGE_LABEL_CUES,
    ...KG_CUES,
    ...GRAMS_CUES,
    ...CM_CUES,
    ...METERS_CUES,
    ...NAME_CUES,
    'weight'
  ].filter((w) => !SINGLE_LETTER_UNITS.has(w))
);

type ResolvedUnitBinding =
  | { field: 'ageMonths'; ageUnit: AgeUnit; factor: 1 }
  | { field: 'weightKg'; factor: 1 | 0.001 }
  | { field: 'heightCm'; factor: 1 | 100 };

function classifyCueToken(
  token: NormalizedToken | undefined,
  numericValue: number | null,
  hasPreAgeCue: boolean
): ResolvedUnitBinding | null {
  if (!token || token.kind !== 'word') {
    return null;
  }
  const w = token.lower;
  if (MONTHS_UNIT_CUES.has(w)) {
    return { field: 'ageMonths', ageUnit: 'months', factor: 1 };
  }
  if (YEARS_UNIT_CUES.has(w) || AGE_LABEL_CUES.has(w)) {
    return { field: 'ageMonths', ageUnit: 'years', factor: 1 };
  }
  if (GRAMS_CUES.has(w)) {
    return { field: 'weightKg', factor: 0.001 };
  }
  if (KG_CUES.has(w)) {
    return { field: 'weightKg', factor: 1 };
  }
  if (CM_CUES.has(w)) {
    return { field: 'heightCm', factor: 1 };
  }
  if (METERS_CUES.has(w)) {
    if (!hasPreAgeCue && numericValue !== null && numericValue > 0 && numericValue < 3) {
      return { field: 'heightCm', factor: 100 };
    }
    return null;
  }
  return null;
}

function findImmediatePreLabel(
  tokens: NormalizedToken[],
  spanStart: number,
  claimedIndices: Set<number>
): NormalizedToken | undefined {
  let idx = spanStart - 1;
  while (idx >= 0 && !claimedIndices.has(idx)) {
    const tok = tokens[idx];
    if (tok.kind === 'punct') {
      if (tok.raw === ':' || tok.raw === '-' || tok.raw === '=') {
        idx -= 1;
        continue;
      }
      return undefined;
    }
    if (tok.kind === 'word' && tok.lower === 'is') {
      idx -= 1;
      continue;
    }
    return tok;
  }
  return undefined;
}

function postTokenLeadsIntoNextValue(
  tokens: NormalizedToken[],
  postIdx: number,
  claimedIndices: Set<number>
): boolean {
  const postTok = tokens[postIdx];
  if (!postTok || postTok.kind !== 'word' || !FIELD_LABEL_WORDS.has(postTok.lower)) {
    return false;
  }
  let nextIdx = postIdx + 1;
  while (nextIdx < tokens.length) {
    const t = tokens[nextIdx];
    if (t.kind === 'punct' && (t.raw === ':' || t.raw === '-' || t.raw === '=')) {
      nextIdx += 1;
      continue;
    }
    if (t.kind === 'word' && t.lower === 'is') {
      nextIdx += 1;
      continue;
    }
    return claimedIndices.has(nextIdx);
  }
  return false;
}

function resolveSpanBinding(
  tokens: NormalizedToken[],
  span: NumberTokenSpan,
  claimedIndices: Set<number>
): ResolvedUnitBinding | null {
  const numVal = span.kind === 'parsed_number' ? span.value : null;
  const preToken = findImmediatePreLabel(tokens, span.start, claimedIndices);
  const preLower = preToken?.kind === 'word' ? preToken.lower : '';
  const hasPreAgeCue = AGE_LABEL_CUES.has(preLower);

  // Explicit post-unit token overrides generic pre-labels (Decision #3 & grams rule),
  // unless postToken is a bare field label introducing the next numeric value.
  const postIdx = span.end + 1;
  if (!postTokenLeadsIntoNextValue(tokens, postIdx, claimedIndices)) {
    const postBinding = classifyCueToken(tokens[postIdx], numVal, hasPreAgeCue);
    if (postBinding) {
      return postBinding;
    }
  }

  return classifyCueToken(preToken, numVal, hasPreAgeCue);
}

function detectTranscriptLanguage(
  tokens: NormalizedToken[],
  spans: NumberTokenSpan[],
  fallbackHint: AppLanguage
): AppLanguage | 'mixed' {
  const found = new Set<AppLanguage>();

  for (const tok of tokens) {
    if (tok.script === 'te') {
      found.add('te');
    } else if (tok.script === 'hi') {
      found.add('hi');
    } else if (tok.kind === 'word' && ALL_FIELD_STOP_WORDS.has(tok.lower)) {
      if (
        [
          'nela',
          'nelalu',
          'samvatsaram',
          'samvatsaralu',
          'yellu',
          'vayasu',
          'baruvu',
          'etthu',
          'peru'
        ].includes(tok.lower)
      ) {
        found.add('te');
      } else if (
        ['saal', 'varsh', 'mahina', 'mahine', 'wajan', 'vajan', 'lambai', 'kad', 'naam'].includes(
          tok.lower
        )
      ) {
        found.add('hi');
      } else if (
        ['year', 'years', 'yr', 'yrs', 'month', 'months', 'mo', 'mos', 'age', 'height', 'name', 'child', 'weight'].includes(
          tok.lower
        )
      ) {
        found.add('en');
      }
    }
  }

  for (const span of spans) {
    if (span.kind === 'parsed_number' && span.langTag !== 'digit') {
      found.add(span.langTag);
    }
  }

  if (found.size === 0) {
    return fallbackHint;
  }
  if (found.size === 1) {
    return Array.from(found)[0];
  }
  return 'mixed';
}

function extractChildName(
  tokens: NormalizedToken[],
  claimedIndices: Set<number>,
  unrecognizedQuantifierIndices: Set<number>
): string | null {
  // 1. Explicit cue: "child name", "name is", "name", "peru", "naam", unicode cues
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok.kind !== 'word' || !NAME_CUES.has(tok.lower)) {
      continue;
    }

    let j = i + 1;
    while (
      j < tokens.length &&
      (tokens[j].lower === 'is' ||
        tokens[j].raw === ':' ||
        tokens[j].raw === '-' ||
        tokens[j].raw === '=')
    ) {
      j += 1;
    }

    const collected: string[] = [];
    while (j < tokens.length && collected.length < 4) {
      const candidate = tokens[j];
      if (
        candidate.kind !== 'word' ||
        claimedIndices.has(j) ||
        unrecognizedQuantifierIndices.has(j) ||
        ALL_FIELD_STOP_WORDS.has(candidate.lower) ||
        NAME_CONNECTORS.has(candidate.lower)
      ) {
        break;
      }
      if (!NAME_FILLER_WORDS.has(candidate.lower)) {
        collected.push(candidate.raw);
      }
      j += 1;
    }

    if (collected.length > 0) {
      return formatChildNameScriptPreserving(collected);
    }

    // Handle SOV apposition immediately preceding cue word ("Ananya peru, ...")
    if (i > 0) {
      const back: string[] = [];
      let k = i - 1;
      while (k >= 0 && back.length < 3) {
        const candidate = tokens[k];
        if (
          candidate.kind !== 'word' ||
          claimedIndices.has(k) ||
          unrecognizedQuantifierIndices.has(k) ||
          ALL_FIELD_STOP_WORDS.has(candidate.lower) ||
          NAME_CONNECTORS.has(candidate.lower)
        ) {
          break;
        }
        if (!NAME_FILLER_WORDS.has(candidate.lower)) {
          back.unshift(candidate.raw);
        }
        k -= 1;
      }
      if (back.length > 0) {
        return formatChildNameScriptPreserving(back);
      }
    }
  }

  // 2. Fallback: leading 1..3 alphabetic tokens before first field/number/cue token
  const fallbackRaw: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (
      tok.kind !== 'word' ||
      claimedIndices.has(i) ||
      unrecognizedQuantifierIndices.has(i) ||
      ALL_FIELD_STOP_WORDS.has(tok.lower)
    ) {
      break;
    }
    if (!NAME_FILLER_WORDS.has(tok.lower)) {
      fallbackRaw.push(tok.raw);
      if (fallbackRaw.length === 3) {
        break;
      }
    }
  }

  if (fallbackRaw.length > 0) {
    return formatChildNameScriptPreserving(fallbackRaw);
  }

  return null;
}

/**
 * Deterministically parses typed Telugu, Hindi, English, or code-switched child growth transcripts.
 * Never makes external network/LLM calls and never auto-assigns unlabeled numbers.
 */
export function parseGrowthTranscript(
  rawTranscript: string,
  languageHint: AppLanguage = 'en'
): ParsedGrowthFields {
  const warnings: string[] = [];

  if (rawTranscript.trim().length === 0) {
    return {
      childName: null,
      ageMonths: null,
      ageInputValue: null,
      ageInputUnit: null,
      weightKg: null,
      heightCm: null,
      unassignedNumbers: [],
      detectedLanguage: languageHint,
      confidence: 'low',
      missingFields: ['childName', 'ageMonths', 'weightKg', 'heightCm'],
      warnings: ['Transcript is empty. Enter text or fill structured fields directly.'],
      parserSource: 'rule_based'
    };
  }

  if (rawTranscript.length > RAW_TRANSCRIPT_MAX_LENGTH) {
    return {
      childName: null,
      ageMonths: null,
      ageInputValue: null,
      ageInputUnit: null,
      weightKg: null,
      heightCm: null,
      unassignedNumbers: [],
      detectedLanguage: languageHint,
      confidence: 'low',
      missingFields: ['childName', 'ageMonths', 'weightKg', 'heightCm'],
      warnings: [`Transcript exceeds maximum length of ${RAW_TRANSCRIPT_MAX_LENGTH} characters.`],
      parserSource: 'rule_based'
    };
  }

  const { tokens } = tokenizeTranscript(rawTranscript);
  const spans = scanNumberSpans(tokens);

  const claimedTokenIndices = new Set<number>();
  for (const span of spans) {
    for (let idx = span.start; idx <= span.end; idx += 1) {
      claimedTokenIndices.add(idx);
    }
  }

  // Flag standalone unrecognized non-field words immediately preceding unit-only words
  // (e.g., unlisted Hindi words "ikkees mahine", "saintees kilo", unsupported "sunna kg")
  const unrecognizedQuantifierIndices = new Set<number>();
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const cur = tokens[i];
    const next = tokens[i + 1];
    if (
      cur.kind === 'word' &&
      !claimedTokenIndices.has(i) &&
      !ALL_FIELD_STOP_WORDS.has(cur.lower) &&
      !NAME_FILLER_WORDS.has(cur.lower) &&
      !NAME_CONNECTORS.has(cur.lower) &&
      next.kind === 'word' &&
      UNIT_ONLY_WORDS.has(next.lower)
    ) {
      unrecognizedQuantifierIndices.add(i);
      warnings.push(
        `Unrecognized verbal number or value "${cur.raw}" before "${next.raw}". Please review manually.`
      );
    }
  }

  let ageMonths: number | null = null;
  let ageInputValue: number | null = null;
  let ageInputUnit: AgeUnit | null = null;
  let weightKg: number | null = null;
  let heightCm: number | null = null;
  const unassignedNumbers: number[] = [];
  let boundsFailed = false;

  for (const span of spans) {
    if (span.kind === 'invalid_number_phrase') {
      warnings.push(span.reason);
      continue;
    }

    const binding = resolveSpanBinding(tokens, span, claimedTokenIndices);
    if (!binding) {
      unassignedNumbers.push(span.value);
      continue;
    }

    if (binding.field === 'ageMonths') {
      if (ageInputValue !== null) {
        unassignedNumbers.push(span.value);
        warnings.push(
          `Multiple age values detected (${span.value} ${binding.ageUnit}); kept first value and flagged duplicate for review.`
        );
        continue;
      }

      const canonicalAge = toCanonicalAgeMonths(span.value, binding.ageUnit);
      if (!canonicalAge.ok) {
        boundsFailed = true;
        warnings.push(canonicalAge.error);
        continue;
      }

      ageInputValue = span.value;
      ageInputUnit = binding.ageUnit;
      ageMonths = canonicalAge.value;
      continue;
    }

    if (binding.field === 'weightKg') {
      const normalizedKg = Math.round(span.value * binding.factor * 1000) / 1000;
      if (weightKg !== null) {
        unassignedNumbers.push(normalizedKg);
        warnings.push(
          `Multiple weight values detected (${normalizedKg} kg); kept first value and flagged duplicate for review.`
        );
        continue;
      }
      if (!Number.isFinite(normalizedKg) || normalizedKg <= 0 || normalizedKg > WEIGHT_KG_MAX) {
        boundsFailed = true;
        warnings.push(
          `Extracted weight ${normalizedKg} kg is outside allowed range (> 0 and <= ${WEIGHT_KG_MAX} kg).`
        );
        continue;
      }
      weightKg = normalizedKg;
      continue;
    }

    if (binding.field === 'heightCm') {
      const normalizedCm = Math.round(span.value * binding.factor * 1000) / 1000;
      if (heightCm !== null) {
        unassignedNumbers.push(normalizedCm);
        warnings.push(
          `Multiple height values detected (${normalizedCm} cm); kept first value and flagged duplicate for review.`
        );
        continue;
      }
      if (!Number.isFinite(normalizedCm) || normalizedCm <= 0 || normalizedCm > HEIGHT_CM_MAX) {
        boundsFailed = true;
        warnings.push(
          `Extracted height ${normalizedCm} cm is outside allowed range (> 0 and <= ${HEIGHT_CM_MAX} cm).`
        );
        continue;
      }
      heightCm = normalizedCm;
    }
  }

  if (unassignedNumbers.length > 0) {
    warnings.push(
      `Unlabeled or ambiguous number(s) found (${unassignedNumbers.join(', ')}); never auto-assigned.`
    );
  }

  let childName = extractChildName(
    tokens,
    claimedTokenIndices,
    unrecognizedQuantifierIndices
  );
  if (childName !== null && childName.length > CHILD_NAME_MAX_LENGTH) {
    boundsFailed = true;
    warnings.push(
      `Extracted child name exceeds ${CHILD_NAME_MAX_LENGTH} characters and needs manual review.`
    );
    childName = null;
  }

  const missingFields: GrowthFieldKey[] = [];
  if (childName === null) {
    missingFields.push('childName');
  }
  if (ageMonths === null) {
    missingFields.push('ageMonths');
  }
  if (weightKg === null) {
    missingFields.push('weightKg');
  }
  if (heightCm === null) {
    missingFields.push('heightCm');
  }

  const presentCount = 4 - missingFields.length;
  let confidence: ParsedGrowthFields['confidence'];
  if (boundsFailed || presentCount < 2) {
    confidence = 'low';
  } else if (
    presentCount === 4 &&
    unassignedNumbers.length === 0 &&
    warnings.length === 0
  ) {
    confidence = 'high';
  } else {
    confidence = 'partial';
  }

  return {
    childName,
    ageMonths,
    ageInputValue,
    ageInputUnit,
    weightKg,
    heightCm,
    unassignedNumbers,
    detectedLanguage: detectTranscriptLanguage(tokens, spans, languageHint),
    confidence,
    missingFields,
    warnings,
    parserSource: 'rule_based'
  };
}
