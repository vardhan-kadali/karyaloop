export type AppLanguage = 'en' | 'te' | 'hi';

export type ConfirmationMethod = 'voice' | 'button';

export type ConfirmationIntent = 'confirm' | 'reject' | 'unknown';

export const CONFIRMATION_KEYWORD_MAX_LENGTH = 64;

export interface DraftConfirmationDetails {
  confirmationMethod: ConfirmationMethod;
  confirmationKeyword: string | null;
  confirmedAt: string;
}

export interface ConfirmationMatchResult {
  intent: ConfirmationIntent;
  matchedKeyword: string | null;
  matchedLanguage: AppLanguage | null;
  normalizedUtterance: string;
}

interface PhraseEntry {
  keyword: string;
  language: AppLanguage;
}

const CONFIRM_PHRASES: Readonly<Record<string, PhraseEntry>> = {
  // English (SPEC.md 3.4)
  yes: { keyword: 'Yes', language: 'en' },
  yeah: { keyword: 'Yeah', language: 'en' },
  yep: { keyword: 'Yep', language: 'en' },
  confirm: { keyword: 'Confirm', language: 'en' },
  ok: { keyword: 'OK', language: 'en' },
  okay: { keyword: 'Okay', language: 'en' },
  save: { keyword: 'Save', language: 'en' },
  // Telugu (Latin & Unicode script)
  avunu: { keyword: 'Avunu', language: 'te' },
  avnu: { keyword: 'Avnu', language: 'te' },
  aunu: { keyword: 'Aunu', language: 'te' },
  అవును: { keyword: 'అవును', language: 'te' },
  // Hindi (Latin & Devanagari script)
  haan: { keyword: 'Haan', language: 'hi' },
  ha: { keyword: 'Ha', language: 'hi' },
  han: { keyword: 'Han', language: 'hi' },
  'ji haan': { keyword: 'Ji haan', language: 'hi' },
  हाँ: { keyword: 'हाँ', language: 'hi' },
  हां: { keyword: 'हां', language: 'hi' },
  'जी हाँ': { keyword: 'जी हाँ', language: 'hi' }
};

const REJECT_PHRASES: Readonly<Record<string, PhraseEntry>> = {
  // English (SPEC.md 3.4)
  no: { keyword: 'No', language: 'en' },
  nope: { keyword: 'Nope', language: 'en' },
  cancel: { keyword: 'Cancel', language: 'en' },
  wrong: { keyword: 'Wrong', language: 'en' },
  edit: { keyword: 'Edit', language: 'en' },
  retry: { keyword: 'Retry', language: 'en' },
  // Telugu (Latin & Unicode script)
  kaadu: { keyword: 'Kaadu', language: 'te' },
  kadu: { keyword: 'Kadu', language: 'te' },
  kadhu: { keyword: 'Kadhu', language: 'te' },
  కాదు: { keyword: 'కాదు', language: 'te' },
  // Hindi (Latin & Devanagari script)
  nahi: { keyword: 'Nahi', language: 'hi' },
  nahin: { keyword: 'Nahin', language: 'hi' },
  na: { keyword: 'Na', language: 'hi' },
  नहीं: { keyword: 'नहीं', language: 'hi' },
  नही: { keyword: 'नही', language: 'hi' }
};

const OUTER_AND_SEPARATOR_PUNCT_REGEX = /[.,;:!?()[\]"'“”‘’।\u0965]+/g;

/**
 * Normalizes a spoken confirmation utterance for strict whole-utterance matching
 * without stripping Unicode combining marks needed by Telugu and Devanagari scripts.
 */
export function normalizeConfirmationUtterance(transcript: string): string {
  return transcript
    .normalize('NFKC')
    .toLowerCase()
    .replace(OUTER_AND_SEPARATOR_PUNCT_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Performs strict whole-utterance confirmation matching per SPEC.md 3.4.
 * Longer sentences, contradictory terms, negated phrases, and unrelated speech return 'unknown'.
 */
export function matchConfirmationKeyword(transcript: string): ConfirmationMatchResult {
  const normalizedUtterance = normalizeConfirmationUtterance(transcript);
  if (normalizedUtterance.length === 0) {
    return {
      intent: 'unknown',
      matchedKeyword: null,
      matchedLanguage: null,
      normalizedUtterance
    };
  }

  const confirmMatch = CONFIRM_PHRASES[normalizedUtterance];
  if (confirmMatch) {
    return {
      intent: 'confirm',
      matchedKeyword: confirmMatch.keyword,
      matchedLanguage: confirmMatch.language,
      normalizedUtterance
    };
  }

  const rejectMatch = REJECT_PHRASES[normalizedUtterance];
  if (rejectMatch) {
    return {
      intent: 'reject',
      matchedKeyword: rejectMatch.keyword,
      matchedLanguage: rejectMatch.language,
      normalizedUtterance
    };
  }

  return {
    intent: 'unknown',
    matchedKeyword: null,
    matchedLanguage: null,
    normalizedUtterance
  };
}

export type ConfirmationMethodKeywordResult =
  | {
      ok: true;
      value: {
        confirmationMethod: ConfirmationMethod;
        confirmationKeyword: string | null;
      };
    }
  | { ok: false; error: string };

/**
 * Enforces M5 strict method-specific confirmation rules shared across client storage and server sync:
 * - 'voice' requires a non-null trimmed keyword (<= 64 chars) matching an explicit affirmative phrase.
 * - 'button' requires confirmationKeyword === null.
 */
export function validateConfirmationMethodAndKeyword(
  confirmationMethod: unknown,
  confirmationKeyword: unknown
): ConfirmationMethodKeywordResult {
  if (confirmationMethod === 'voice') {
    if (typeof confirmationKeyword !== 'string') {
      return {
        ok: false,
        error: 'Voice confirmation requires a recognized confirmation keyword.'
      };
    }

    const trimmedKeyword = confirmationKeyword.trim();
    if (
      trimmedKeyword.length === 0 ||
      trimmedKeyword.length > CONFIRMATION_KEYWORD_MAX_LENGTH
    ) {
      return {
        ok: false,
        error: 'Voice confirmation keyword cannot be empty or exceed 64 characters.'
      };
    }

    const match = matchConfirmationKeyword(trimmedKeyword);
    if (match.intent !== 'confirm') {
      return {
        ok: false,
        error: `Voice confirmation keyword "${trimmedKeyword}" is not an explicit recognized affirmative phrase.`
      };
    }

    return {
      ok: true,
      value: {
        confirmationMethod: 'voice',
        confirmationKeyword: trimmedKeyword
      }
    };
  }

  if (confirmationMethod === 'button') {
    if (confirmationKeyword !== null) {
      return {
        ok: false,
        error: 'Button confirmation metadata must use confirmationKeyword = null.'
      };
    }

    return {
      ok: true,
      value: {
        confirmationMethod: 'button',
        confirmationKeyword: null
      }
    };
  }

  return {
    ok: false,
    error: 'Explicit confirmationMethod ("voice" or "button") is required before saving.'
  };
}
