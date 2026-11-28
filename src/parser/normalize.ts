export type TokenScript = 'latin' | 'te' | 'hi' | 'numeric' | 'punct' | 'other';

export interface NormalizedToken {
  kind: 'word' | 'number' | 'punct';
  raw: string;
  lower: string;
  script: TokenScript;
  numericValue?: number;
}

const TELUGU_DIGIT_START = 0x0c66;
const DEVANAGARI_DIGIT_START = 0x0966;

const HYPHENATED_TENS_REGEX =
  /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)\b/gi;

const ATTACHED_NUM_LETTER_REGEX = /(\d+(?:\.\d+)?)([\p{L}\p{M}]+)/gu;
const ATTACHED_LETTER_NUM_REGEX = /([\p{L}\p{M}]+)(\d+(?:\.\d+)?)/gu;

const PUNCT_WRAP_REGEX = /^([(\["'“”‘’]+)?(.*?)([,;:!?.()\]"'“”‘’।\u0965]+)?$/u;
const INTEGER_STRING_REGEX = /^\d+$/;
const DECIMAL_PHRASE_WORDS = new Set(['point', 'dashamlav', 'dot']);

/**
 * Converts Telugu and Devanagari Unicode digits to ASCII 0-9.
 */
export function mapUnicodeDigitsToAscii(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= TELUGU_DIGIT_START && code <= TELUGU_DIGIT_START + 9) {
      out += String(code - TELUGU_DIGIT_START);
    } else if (code >= DEVANAGARI_DIGIT_START && code <= DEVANAGARI_DIGIT_START + 9) {
      out += String(code - DEVANAGARI_DIGIT_START);
    } else {
      out += input[i];
    }
  }
  return out;
}

export function detectWordScript(token: string): TokenScript {
  if (/[\u0C00-\u0C7F]/.test(token)) {
    return 'te';
  }
  if (/[\u0900-\u097F]/.test(token)) {
    return 'hi';
  }
  if (/[A-Za-z]/.test(token)) {
    return 'latin';
  }
  return 'other';
}

export function formatChildNameScriptPreserving(rawTokens: string[]): string {
  return rawTokens
    .map((token) => {
      const script = detectWordScript(token);
      if (script === 'latin') {
        const lower = token.toLowerCase();
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      }
      return token;
    })
    .join(' ')
    .trim();
}

export function normalizeTranscriptText(raw: string): string {
  const nfkc = raw.normalize('NFKC');
  const asciiDigits = mapUnicodeDigitsToAscii(nfkc);
  const splitHyphens = asciiDigits.replace(HYPHENATED_TENS_REGEX, '$1 $2');
  const splitRight = splitHyphens.replace(ATTACHED_NUM_LETTER_REGEX, '$1 $2');
  const splitBoth = splitRight.replace(ATTACHED_LETTER_NUM_REGEX, '$1 $2');
  return splitBoth.replace(/\s+/g, ' ').trim();
}

function pushFragmentTokens(chunk: string, out: NormalizedToken[]): void {
  const match = PUNCT_WRAP_REGEX.exec(chunk);
  if (!match) {
    return;
  }

  const leading = match[1] ?? '';
  const core = match[2] ?? '';
  const trailing = match[3] ?? '';

  for (const ch of leading) {
    out.push({ kind: 'punct', raw: ch, lower: ch, script: 'punct' });
  }

  if (core.length > 0) {
    if (/^\d+(?:\.\d+)?$/.test(core)) {
      const parsed = Number(core);
      if (Number.isFinite(parsed)) {
        out.push({
          kind: 'number',
          raw: core,
          lower: core,
          script: 'numeric',
          numericValue: parsed
        });
      }
    } else if (/^[,;:!?./()[\]"'“”‘’।\u0965]+$/.test(core)) {
      for (const ch of core) {
        out.push({ kind: 'punct', raw: ch, lower: ch, script: 'punct' });
      }
    } else {
      out.push({
        kind: 'word',
        raw: core,
        lower: core.toLowerCase(),
        script: detectWordScript(core)
      });
    }
  }

  for (const ch of trailing) {
    out.push({ kind: 'punct', raw: ch, lower: ch, script: 'punct' });
  }
}

/**
 * Joins explicit decimal phrases ("point" | "dashamlav" | "dot") ONLY when integer digit
 * tokens appear immediately on both sides ("11 point 5" -> 11.5).
 */
function collapseDigitDecimalPhrases(tokens: NormalizedToken[]): NormalizedToken[] {
  const merged: NormalizedToken[] = [];
  let i = 0;

  while (i < tokens.length) {
    const cur = tokens[i];
    const mid = tokens[i + 1];
    const rhs = tokens[i + 2];

    if (
      cur &&
      mid &&
      rhs &&
      cur.kind === 'number' &&
      INTEGER_STRING_REGEX.test(cur.raw) &&
      mid.kind === 'word' &&
      DECIMAL_PHRASE_WORDS.has(mid.lower) &&
      rhs.kind === 'number' &&
      INTEGER_STRING_REGEX.test(rhs.raw)
    ) {
      const combined = `${cur.raw}.${rhs.raw}`;
      merged.push({
        kind: 'number',
        raw: combined,
        lower: combined,
        script: 'numeric',
        numericValue: Number(combined)
      });
      i += 3;
      continue;
    }

    merged.push(cur);
    i += 1;
  }

  return merged;
}

export function tokenizeTranscript(rawTranscript: string): {
  normalizedText: string;
  tokens: NormalizedToken[];
} {
  const normalizedText = normalizeTranscriptText(rawTranscript);
  if (normalizedText.length === 0) {
    return { normalizedText: '', tokens: [] };
  }

  const rawTokens: NormalizedToken[] = [];
  for (const chunk of normalizedText.split(' ')) {
    if (chunk.length > 0) {
      pushFragmentTokens(chunk, rawTokens);
    }
  }

  return {
    normalizedText,
    tokens: collapseDigitDecimalPhrases(rawTokens)
  };
}
