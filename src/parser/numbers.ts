import type { AppLanguage } from '../types/growth';
import type { NormalizedToken } from './normalize';

export type NumberLangTag = AppLanguage | 'digit';

export interface ParsedNumberSpan {
  kind: 'parsed_number';
  start: number;
  end: number;
  value: number;
  langTag: NumberLangTag;
  rawText: string;
}

export interface InvalidNumberPhraseSpan {
  kind: 'invalid_number_phrase';
  start: number;
  end: number;
  reason: string;
  rawText: string;
}

export type NumberTokenSpan = ParsedNumberSpan | InvalidNumberPhraseSpan;

// --- English lexicon (0–240) ---
const EN_UNITS: Record<string, number> = {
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
  nineteen: 19
};

const EN_TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90
};

// --- Telugu lexicon (1–240 + half-units; sunna/సున్నా intentionally omitted per SPEC.md) ---
const TE_UNITS: Record<string, number> = {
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
  'పందొమ్మిది': 19
};

const TE_TENS: Record<string, number> = {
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
  'తొంభై': 90
};

const TE_FUSED_HALF_UNITS: Record<string, number> = {
  okatinara: 1.5,
  rendunnara: 2.5,
  moodunnara: 3.5,
  nalugunnara: 4.5,
  aidunnara: 5.5,
  aarunnara: 6.5,
  edunnara: 7.5,
  enimidinnara: 8.5,
  tommidinnara: 9.5,
  padinara: 10.5,
  padakondunnara: 11.5,
  pannendunnara: 12.5,
  'ఒకటిన్నర': 1.5,
  'రెండున్నర': 2.5,
  'మూడున్నర': 3.5,
  'నాలుగున్నర': 4.5,
  'ఐదున్నర': 5.5,
  'ఆరున్నర': 6.5,
  'ఏడున్నర': 7.5,
  'ఎనిమిదిన్నర': 8.5,
  'తొమ్మిదిన్నర': 9.5,
  'పదిన్నర': 10.5,
  'పదకొండున్నర': 11.5,
  'పన్నెండున్నర': 12.5
};

const TE_HUNDRED_BASE_WORDS = new Set(['vanda', 'noota', 'వంద', 'నూట']);
const TE_NARA_SUFFIX = new Set(['nara', 'న్నర']);
const TE_RENDU = new Set(['rendu', 'రెండు']);
const TE_OKATI = new Set(['okati', 'ఒకటి']);
const TE_VANDALU = new Set(['vandalu', 'వందలు']);
const TE_VANDALA = new Set(['vandala', 'వందల']);
const TE_VANDA_SINGULAR = new Set(['vanda', 'వంద']);

// --- Hindi closed enumerated lexicon (SPEC.md 3.2.3) ---
const HI_ZERO_TO_TWENTY: Record<string, number> = {
  shunya: 0,
  zero: 0,
  'शून्य': 0,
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
  'बीस': 20
};

const HI_MULTIPLES_OF_FIVE_TO_95: Record<string, number> = {
  pachchees: 25,
  pachees: 25,
  'पच्चीस': 25,
  tees: 30,
  'तीस': 30,
  paintees: 35,
  'पैंतीस': 35,
  chalis: 40,
  chaalis: 40,
  'चालीस': 40,
  paintalis: 45,
  'पैंतालीस': 45,
  pachaas: 50,
  pachas: 50,
  'पचास': 50,
  pachpan: 55,
  'पचपन': 55,
  saath: 60,
  sath: 60,
  'साठ': 60,
  painsath: 65,
  'पैंसठ': 65,
  sattar: 70,
  'सत्तर': 70,
  pachhattar: 75,
  'पचहत्तर': 75,
  assi: 80,
  'अस्सी': 80,
  pachasi: 85,
  'पचासी': 85,
  nabbe: 90,
  'नब्बे': 90,
  panchaanve: 95,
  panchanve: 95,
  'पचानवे': 95,
  'पन्चानवे': 95
};

const HI_SAU = new Set(['sau', 'सौ']);
const HI_EK = new Set(['ek', 'एक']);
const HI_DO = new Set(['do', 'दो']);
const HI_HALF_WORDS: Record<string, number> = {
  dedh: 1.5,
  'डेढ़': 1.5,
  dhai: 2.5,
  'ढाई': 2.5
};
const HI_SAADHE_PREFIX = new Set(['saadhe', 'sadhe', 'साढ़े']);

const DECIMAL_WORDS = new Set(['point', 'dashamlav', 'dot']);
const OUT_OF_RANGE_SCALE_WORDS = new Set([
  'thousand',
  'million',
  'billion',
  'lakh',
  'lac',
  'crore',
  'hazaar',
  'hazar',
  'हज़ार',
  'हजार',
  'veyi',
  'veyyi',
  'వేయి',
  'వెయ్యి'
]);

export const RECOGNIZED_CUE_WORDS_FOR_LOOKAHEAD = new Set([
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
  'वर्ष',
  'age',
  'vayasu',
  'వయసు',
  'उम्र',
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
  'महीने',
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
  'किलो',
  'g',
  'gm',
  'gms',
  'gram',
  'grams',
  'గ్రాములు',
  'ग्राम',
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
  'सेमी',
  'm',
  'meter',
  'meters'
]);

const DO_STOPWORD_FOLLOWERS = new Set([
  'not',
  'you',
  'we',
  'they',
  'have',
  'it',
  'this',
  'that',
  'check',
  'entry'
]);

function sliceRawText(tokens: NormalizedToken[], start: number, end: number): string {
  return tokens
    .slice(start, end + 1)
    .map((t) => t.raw)
    .join(' ');
}

function getHiEnumerated1To95(token: NormalizedToken | undefined): number | null {
  if (!token || token.kind !== 'word') {
    return null;
  }
  const lowVal = HI_ZERO_TO_TWENTY[token.lower];
  if (lowVal !== undefined && lowVal >= 1 && lowVal <= 20) {
    return lowVal;
  }
  const mult5 = HI_MULTIPLES_OF_FIVE_TO_95[token.lower];
  if (mult5 !== undefined) {
    return mult5;
  }
  return null;
}

function parseEnglish0To99(
  tokens: NormalizedToken[],
  pos: number
): { value: number; end: number } | null {
  const first = tokens[pos];
  if (!first || first.kind !== 'word') {
    return null;
  }
  if (first.lower in EN_UNITS) {
    return { value: EN_UNITS[first.lower], end: pos };
  }
  if (first.lower in EN_TENS) {
    const base = EN_TENS[first.lower];
    const next = tokens[pos + 1];
    if (next && next.kind === 'word' && next.lower in EN_UNITS) {
      const unit = EN_UNITS[next.lower];
      if (unit >= 1 && unit <= 9) {
        return { value: base + unit, end: pos + 1 };
      }
    }
    return { value: base, end: pos };
  }
  return null;
}

function parseTelugu1To99(
  tokens: NormalizedToken[],
  pos: number
): { value: number; end: number } | null {
  const first = tokens[pos];
  if (!first || first.kind !== 'word') {
    return null;
  }
  if (first.lower in TE_UNITS) {
    return { value: TE_UNITS[first.lower], end: pos };
  }
  if (first.lower in TE_TENS) {
    const base = TE_TENS[first.lower];
    const next = tokens[pos + 1];
    if (next && next.kind === 'word' && next.lower in TE_UNITS) {
      const unit = TE_UNITS[next.lower];
      if (unit >= 1 && unit <= 9) {
        return { value: base + unit, end: pos + 1 };
      }
    }
    return { value: base, end: pos };
  }
  return null;
}

/**
 * Matches strict SPEC.md <Telugu 1..40>: units(1..19), tens(20,30,40), or tens(20,30)+units(1..9).
 * Rejects >= 41 (such as nalabhai okati) so callers can fail the full 200+ phrase.
 */
function parseStrictTelugu1To40(
  tokens: NormalizedToken[],
  pos: number
): { ok: true; value: number; end: number } | { ok: false; end: number } {
  const first = tokens[pos];
  if (!first || first.kind !== 'word') {
    return { ok: false, end: pos };
  }
  if (first.lower in TE_UNITS) {
    return { ok: true, value: TE_UNITS[first.lower], end: pos };
  }
  if (first.lower in TE_TENS) {
    const base = TE_TENS[first.lower];
    const next = tokens[pos + 1];
    const nextUnit = next && next.kind === 'word' ? TE_UNITS[next.lower] : undefined;
    const endPos = nextUnit !== undefined && nextUnit >= 1 && nextUnit <= 9 ? pos + 1 : pos;
    const total = base + (nextUnit !== undefined && nextUnit >= 1 && nextUnit <= 9 ? nextUnit : 0);

    if (total >= 20 && total <= 40) {
      return { ok: true, value: total, end: endPos };
    }
    return { ok: false, end: endPos };
  }
  return { ok: false, end: pos };
}

function looksLikeCueOrPunctOrEnd(token: NormalizedToken | undefined): boolean {
  if (!token || token.kind === 'punct') {
    return true;
  }
  return token.kind === 'word' && RECOGNIZED_CUE_WORDS_FOR_LOOKAHEAD.has(token.lower);
}

function isSimpleVerbalNumberWord(token: NormalizedToken | undefined): boolean {
  if (!token || token.kind !== 'word') {
    return false;
  }
  return (
    token.lower in EN_UNITS ||
    token.lower in EN_TENS ||
    token.lower in TE_UNITS ||
    token.lower in TE_TENS ||
    token.lower in HI_ZERO_TO_TWENTY ||
    token.lower in HI_MULTIPLES_OF_FIVE_TO_95
  );
}

function consumeEnglishSpan(tokens: NormalizedToken[], pos: number): NumberTokenSpan | null {
  const t0 = tokens[pos];
  const t1 = tokens[pos + 1];
  if (!t0 || t0.kind !== 'word') {
    return null;
  }

  // Reject multiplier + thousand/million/lakh/crore
  if (t1 && t1.kind === 'word' && OUT_OF_RANGE_SCALE_WORDS.has(t1.lower)) {
    const endIdx = pos + 1;
    return {
      kind: 'invalid_number_phrase',
      start: pos,
      end: endIdx,
      rawText: sliceRawText(tokens, pos, endIdx),
      reason: `Verbal number "${sliceRawText(tokens, pos, endIdx)}" exceeds the supported 0–240 range.`
    };
  }

  // Case 1: bare "hundred" OR ("one" | "two" | <other word>) + "hundred"
  let hundredIdx = -1;
  let multiplier = 1;

  if (t0.lower === 'hundred') {
    hundredIdx = pos;
    multiplier = 1;
  } else if (t1 && t1.kind === 'word' && t1.lower === 'hundred') {
    if (t0.lower === 'one' || t0.lower === 'two' || t0.lower in EN_UNITS || t0.lower in EN_TENS) {
      hundredIdx = pos + 1;
      multiplier = EN_UNITS[t0.lower] ?? EN_TENS[t0.lower] ?? 0;
    }
  }

  if (hundredIdx !== -1) {
    let cursor = hundredIdx;
    const afterHundred = tokens[hundredIdx + 1];
    let hasAnd = false;
    if (afterHundred && afterHundred.kind === 'word' && afterHundred.lower === 'and') {
      hasAnd = true;
      cursor = hundredIdx + 1;
    }

    const rem = parseEnglish0To99(tokens, cursor + 1);
    if (rem) {
      cursor = rem.end;
      const total = multiplier * 100 + rem.value;
      if (multiplier <= 2 && rem.value >= 1 && rem.value <= 99 && total <= 240) {
        return {
          kind: 'parsed_number',
          start: pos,
          end: cursor,
          value: total,
          langTag: 'en',
          rawText: sliceRawText(tokens, pos, cursor)
        };
      }
      return {
        kind: 'invalid_number_phrase',
        start: pos,
        end: cursor,
        rawText: sliceRawText(tokens, pos, cursor),
        reason: `English verbal number "${sliceRawText(tokens, pos, cursor)}" exceeds the 0–240 limit or is invalid.`
      };
    }

    // If "hundred" had a dangling scale/unknown number after it, or multiplier > 2 (e.g., "three hundred")
    if (multiplier < 1 || multiplier > 2 || hasAnd) {
      return {
        kind: 'invalid_number_phrase',
        start: pos,
        end: cursor,
        rawText: sliceRawText(tokens, pos, cursor),
        reason: `English verbal number "${sliceRawText(tokens, pos, cursor)}" exceeds 240 or is incomplete.`
      };
    }

    return {
      kind: 'parsed_number',
      start: pos,
      end: hundredIdx,
      value: multiplier * 100,
      langTag: 'en',
      rawText: sliceRawText(tokens, pos, hundredIdx)
    };
  }

  // Case 2: 0..99
  const base = parseEnglish0To99(tokens, pos);
  if (base) {
    return {
      kind: 'parsed_number',
      start: pos,
      end: base.end,
      value: base.value,
      langTag: 'en',
      rawText: sliceRawText(tokens, pos, base.end)
    };
  }

  return null;
}

function consumeTeluguSpan(tokens: NormalizedToken[], pos: number): NumberTokenSpan | null {
  const t0 = tokens[pos];
  const t1 = tokens[pos + 1];
  if (!t0 || t0.kind !== 'word') {
    return null;
  }

  // 1. Enumerated fused Telugu half-units (1.5..12.5)
  if (t0.lower in TE_FUSED_HALF_UNITS) {
    return {
      kind: 'parsed_number',
      start: pos,
      end: pos,
      value: TE_FUSED_HALF_UNITS[t0.lower],
      langTag: 'te',
      rawText: t0.raw
    };
  }

  // Unsupported fused half-unit stems > 12.5 (e.g., padamoodunnara / పదమూడున్నర)
  if (
    !(t0.lower in TE_FUSED_HALF_UNITS) &&
    !TE_NARA_SUFFIX.has(t0.lower) &&
    /(?:unnara|innara|nnara|న్నర)$/i.test(t0.lower)
  ) {
    return {
      kind: 'invalid_number_phrase',
      start: pos,
      end: pos,
      rawText: t0.raw,
      reason: `Unsupported fused Telugu half-unit "${t0.raw}" (only 1.5–12.5 fused stems are supported).`
    };
  }

  // 2. Telugu 200 and 201..240 strict oblique grammar
  if (TE_RENDU.has(t0.lower) && t1 && t1.kind === 'word') {
    // Undocumented singular "rendu vanda ..."
    if (TE_VANDA_SINGULAR.has(t1.lower)) {
      const rem = parseTelugu1To99(tokens, pos + 2);
      const endIdx = rem ? rem.end : pos + 1;
      return {
        kind: 'invalid_number_phrase',
        start: pos,
        end: endIdx,
        rawText: sliceRawText(tokens, pos, endIdx),
        reason: `Undocumented Telugu 200+ phrasing "${sliceRawText(tokens, pos, endIdx)}" routed to review.`
      };
    }

    // Exact 200 ("rendu vandalu"), rejecting any trailing remainder
    if (TE_VANDALU.has(t1.lower)) {
      const rem = parseTelugu1To99(tokens, pos + 2);
      if (rem) {
        return {
          kind: 'invalid_number_phrase',
          start: pos,
          end: rem.end,
          rawText: sliceRawText(tokens, pos, rem.end),
          reason: `Unsupported Telugu remainder after "vandalu" in "${sliceRawText(tokens, pos, rem.end)}".`
        };
      }
      if (!looksLikeCueOrPunctOrEnd(tokens[pos + 2])) {
        const endIdx = pos + 2;
        return {
          kind: 'invalid_number_phrase',
          start: pos,
          end: endIdx,
          rawText: sliceRawText(tokens, pos, endIdx),
          reason: `Unsupported token after "${sliceRawText(tokens, pos, pos + 1)}".`
        };
      }
      return {
        kind: 'parsed_number',
        start: pos,
        end: pos + 1,
        value: 200,
        langTag: 'te',
        rawText: sliceRawText(tokens, pos, pos + 1)
      };
    }

    // Strict 201..240 oblique ("rendu vandala" + <Telugu 1..40>)
    if (TE_VANDALA.has(t1.lower)) {
      const remCheck = parseStrictTelugu1To40(tokens, pos + 2);
      if (!remCheck.ok) {
        const nextTok = tokens[pos + 2];
        const endIdx = nextTok && nextTok.kind === 'number' ? pos + 2 : remCheck.end;
        const safeEnd = endIdx >= pos + 2 && tokens[endIdx] ? endIdx : pos + 1;
        return {
          kind: 'invalid_number_phrase',
          start: pos,
          end: safeEnd,
          rawText: sliceRawText(tokens, pos, safeEnd),
          reason: `Unsupported or >240 Telugu phrase "${sliceRawText(tokens, pos, safeEnd)}".`
        };
      }
      return {
        kind: 'parsed_number',
        start: pos,
        end: remCheck.end,
        value: 200 + remCheck.value,
        langTag: 'te',
        rawText: sliceRawText(tokens, pos, remCheck.end)
      };
    }
  }

  // Unsupported 300+ Telugu hundreds
  if (
    t0.lower in TE_UNITS &&
    !TE_OKATI.has(t0.lower) &&
    !TE_RENDU.has(t0.lower) &&
    t1 &&
    t1.kind === 'word' &&
    (TE_VANDALU.has(t1.lower) || TE_VANDALA.has(t1.lower) || TE_VANDA_SINGULAR.has(t1.lower))
  ) {
    const rem = parseTelugu1To99(tokens, pos + 2);
    const endIdx = rem ? rem.end : pos + 1;
    return {
      kind: 'invalid_number_phrase',
      start: pos,
      end: endIdx,
      rawText: sliceRawText(tokens, pos, endIdx),
      reason: `Telugu verbal number "${sliceRawText(tokens, pos, endIdx)}" exceeds the 0–240 bound.`
    };
  }

  // 3. Telugu 100..199: (optional 'okati'/'ఒకటి') + ('vanda'|'noota'|'వంద'|'నూట') + optional(1..99)
  let teHundredPos = -1;
  if (TE_HUNDRED_BASE_WORDS.has(t0.lower)) {
    teHundredPos = pos;
  } else if (
    TE_OKATI.has(t0.lower) &&
    t1 &&
    t1.kind === 'word' &&
    TE_HUNDRED_BASE_WORDS.has(t1.lower)
  ) {
    teHundredPos = pos + 1;
  }

  if (teHundredPos !== -1) {
    const rem = parseTelugu1To99(tokens, teHundredPos + 1);
    if (rem) {
      return {
        kind: 'parsed_number',
        start: pos,
        end: rem.end,
        value: 100 + rem.value,
        langTag: 'te',
        rawText: sliceRawText(tokens, pos, rem.end)
      };
    }
    if (!looksLikeCueOrPunctOrEnd(tokens[teHundredPos + 1])) {
      return {
        kind: 'invalid_number_phrase',
        start: pos,
        end: teHundredPos + 1,
        rawText: sliceRawText(tokens, pos, teHundredPos + 1),
        reason: `Unsupported Telugu token after "${sliceRawText(tokens, pos, teHundredPos)}".`
      };
    }
    return {
      kind: 'parsed_number',
      start: pos,
      end: teHundredPos,
      value: 100,
      langTag: 'te',
      rawText: sliceRawText(tokens, pos, teHundredPos)
    };
  }

  // 4. Telugu 1..99 + optional spaced half-unit ('nara' | 'న్నర')
  const teBase = parseTelugu1To99(tokens, pos);
  if (teBase) {
    const afterBase = tokens[teBase.end + 1];
    if (afterBase && afterBase.kind === 'word' && TE_NARA_SUFFIX.has(afterBase.lower)) {
      if (teBase.value >= 1 && teBase.value <= 20) {
        return {
          kind: 'parsed_number',
          start: pos,
          end: teBase.end + 1,
          value: teBase.value + 0.5,
          langTag: 'te',
          rawText: sliceRawText(tokens, pos, teBase.end + 1)
        };
      }
      return {
        kind: 'invalid_number_phrase',
        start: pos,
        end: teBase.end + 1,
        rawText: sliceRawText(tokens, pos, teBase.end + 1),
        reason: `Unsupported Telugu half-unit "${sliceRawText(tokens, pos, teBase.end + 1)}" (> 20.5 is out of range).`
      };
    }

    return {
      kind: 'parsed_number',
      start: pos,
      end: teBase.end,
      value: teBase.value,
      langTag: 'te',
      rawText: sliceRawText(tokens, pos, teBase.end)
    };
  }

  return null;
}

function consumeHindiSpan(tokens: NormalizedToken[], pos: number): NumberTokenSpan | null {
  const t0 = tokens[pos];
  const t1 = tokens[pos + 1];
  if (!t0 || t0.kind !== 'word') {
    return null;
  }

  // 1. Half-units dedh / dhai
  if (t0.lower in HI_HALF_WORDS) {
    return {
      kind: 'parsed_number',
      start: pos,
      end: pos,
      value: HI_HALF_WORDS[t0.lower],
      langTag: 'hi',
      rawText: t0.raw
    };
  }

  // 2. Enumerated saadhe (3.5..20.5)
  if (HI_SAADHE_PREFIX.has(t0.lower)) {
    if (!t1) {
      return {
        kind: 'invalid_number_phrase',
        start: pos,
        end: pos,
        rawText: t0.raw,
        reason: `Incomplete Hindi half-unit "${t0.raw}".`
      };
    }
    let baseVal: number | null = null;
    if (t1.kind === 'word' && t1.lower in HI_ZERO_TO_TWENTY) {
      baseVal = HI_ZERO_TO_TWENTY[t1.lower];
    } else if (t1.kind === 'number' && /^\d+$/.test(t1.raw) && t1.numericValue !== undefined) {
      baseVal = t1.numericValue;
    }

    if (baseVal !== null && baseVal >= 3 && baseVal <= 20) {
      return {
        kind: 'parsed_number',
        start: pos,
        end: pos + 1,
        value: baseVal + 0.5,
        langTag: 'hi',
        rawText: sliceRawText(tokens, pos, pos + 1)
      };
    }

    return {
      kind: 'invalid_number_phrase',
      start: pos,
      end: pos + 1,
      rawText: sliceRawText(tokens, pos, pos + 1),
      reason: `Unsupported Hindi saadhe combination "${sliceRawText(tokens, pos, pos + 1)}" (must be 3–20).`
    };
  }

  // 3. Bounded sau composition: (optional ek/do) + sau + optional <enumerated 1..95> <= 240
  let sauIdx = -1;
  let multiplier = 1;

  if (HI_SAU.has(t0.lower)) {
    sauIdx = pos;
    multiplier = 1;
  } else if (t1 && t1.kind === 'word' && HI_SAU.has(t1.lower)) {
    if (HI_EK.has(t0.lower)) {
      sauIdx = pos + 1;
      multiplier = 1;
    } else if (HI_DO.has(t0.lower)) {
      sauIdx = pos + 1;
      multiplier = 2;
    } else if (t0.lower in HI_ZERO_TO_TWENTY || t0.lower in HI_MULTIPLES_OF_FIVE_TO_95) {
      const rem = getHiEnumerated1To95(tokens[pos + 2]);
      const endIdx = rem !== null ? pos + 2 : pos + 1;
      return {
        kind: 'invalid_number_phrase',
        start: pos,
        end: endIdx,
        rawText: sliceRawText(tokens, pos, endIdx),
        reason: `Hindi verbal number "${sliceRawText(tokens, pos, endIdx)}" exceeds 240.`
      };
    }
  }

  if (sauIdx !== -1) {
    const nextTok = tokens[sauIdx + 1];
    const rem = getHiEnumerated1To95(nextTok);
    if (rem !== null) {
      const total = multiplier * 100 + rem;
      if (total <= 240) {
        return {
          kind: 'parsed_number',
          start: pos,
          end: sauIdx + 1,
          value: total,
          langTag: 'hi',
          rawText: sliceRawText(tokens, pos, sauIdx + 1)
        };
      }
      return {
        kind: 'invalid_number_phrase',
        start: pos,
        end: sauIdx + 1,
        rawText: sliceRawText(tokens, pos, sauIdx + 1),
        reason: `Hindi verbal number "${sliceRawText(tokens, pos, sauIdx + 1)}" exceeds the 240 limit.`
      };
    }

    // If next token is numeric or an unlisted non-cue word directly before a unit cue
    if (nextTok && !looksLikeCueOrPunctOrEnd(nextTok)) {
      return {
        kind: 'invalid_number_phrase',
        start: pos,
        end: sauIdx + 1,
        rawText: sliceRawText(tokens, pos, sauIdx + 1),
        reason: `Unsupported Hindi remainder after "sau" in "${sliceRawText(tokens, pos, sauIdx + 1)}".`
      };
    }

    return {
      kind: 'parsed_number',
      start: pos,
      end: sauIdx,
      value: multiplier * 100,
      langTag: 'hi',
      rawText: sliceRawText(tokens, pos, sauIdx)
    };
  }

  // Guard cross-language "do": skip bare English "do check" / "do not"
  if (t0.lower === 'do') {
    if (t1 && t1.kind === 'word' && DO_STOPWORD_FOLLOWERS.has(t1.lower)) {
      return null;
    }
    const prev = tokens[pos - 1];
    const hasRelevantNeighbor =
      (prev &&
        (prev.kind === 'punct' ||
          (prev.kind === 'word' &&
            (RECOGNIZED_CUE_WORDS_FOR_LOOKAHEAD.has(prev.lower) ||
              prev.script === 'hi' ||
              isSimpleVerbalNumberWord(prev))))) ||
      (t1 &&
        (t1.kind === 'punct' ||
          (t1.kind === 'word' &&
            (RECOGNIZED_CUE_WORDS_FOR_LOOKAHEAD.has(t1.lower) ||
              t1.script === 'hi' ||
              isSimpleVerbalNumberWord(t1))))) ||
      (!prev && !t1);

    if (!hasRelevantNeighbor) {
      return null;
    }
  }

  // 4. Enumerated 0..20 and multiples of 5 (25..95)
  const val = HI_ZERO_TO_TWENTY[t0.lower] ?? HI_MULTIPLES_OF_FIVE_TO_95[t0.lower];
  if (val !== undefined) {
    return {
      kind: 'parsed_number',
      start: pos,
      end: pos,
      value: val,
      langTag: t0.lower === 'zero' ? 'en' : 'hi',
      rawText: t0.raw
    };
  }

  return null;
}

/**
 * Extracts numeric spans and explicit out-of-range/unsupported number phrases deterministically.
 */
export function scanNumberSpans(tokens: NormalizedToken[]): NumberTokenSpan[] {
  const spans: NumberTokenSpan[] = [];
  let i = 0;

  while (i < tokens.length) {
    const cur = tokens[i];
    const mid = tokens[i + 1];
    const rhs = tokens[i + 2];

    // Reject spoken-word / mixed decimal phrases like "eleven point five" or "11 point five"
    if (
      mid &&
      mid.kind === 'word' &&
      DECIMAL_WORDS.has(mid.lower) &&
      (cur.kind === 'number' || isSimpleVerbalNumberWord(cur)) &&
      rhs &&
      (rhs.kind === 'number' || isSimpleVerbalNumberWord(rhs)) &&
      !(cur.kind === 'number' && rhs.kind === 'number')
    ) {
      spans.push({
        kind: 'invalid_number_phrase',
        start: i,
        end: i + 2,
        rawText: sliceRawText(tokens, i, i + 2),
        reason: `Spoken non-digit decimal phrase "${sliceRawText(tokens, i, i + 2)}" is unsupported; enter digits on both sides (e.g. 11.5).`
      });
      i += 3;
      continue;
    }

    // Explicit large scale tokens ("thousand", "lakh", "hazaar", "veyyi")
    if (cur.kind === 'word' && OUT_OF_RANGE_SCALE_WORDS.has(cur.lower)) {
      spans.push({
        kind: 'invalid_number_phrase',
        start: i,
        end: i,
        rawText: cur.raw,
        reason: `Unsupported large number term "${cur.raw}" (> 240 range).`
      });
      i += 1;
      continue;
    }

    // Numeric digits (including spaced digit + Telugu 'nara'/'న్నర' 1..20 -> 1.5..20.5)
    if (cur.kind === 'number' && cur.numericValue !== undefined) {
      const nextTok = tokens[i + 1];
      if (nextTok && nextTok.kind === 'word' && TE_NARA_SUFFIX.has(nextTok.lower)) {
        if (/^\d+$/.test(cur.raw) && cur.numericValue >= 1 && cur.numericValue <= 20) {
          spans.push({
            kind: 'parsed_number',
            start: i,
            end: i + 1,
            value: cur.numericValue + 0.5,
            langTag: 'te',
            rawText: sliceRawText(tokens, i, i + 1)
          });
          i += 2;
          continue;
        }
        spans.push({
          kind: 'invalid_number_phrase',
          start: i,
          end: i + 1,
          rawText: sliceRawText(tokens, i, i + 1),
          reason: `Unsupported half-unit "${sliceRawText(tokens, i, i + 1)}" (must be integer 1–20 + nara).`
        });
        i += 2;
        continue;
      }

      if (nextTok && nextTok.kind === 'word' && OUT_OF_RANGE_SCALE_WORDS.has(nextTok.lower)) {
        spans.push({
          kind: 'invalid_number_phrase',
          start: i,
          end: i + 1,
          rawText: sliceRawText(tokens, i, i + 1),
          reason: `Number "${sliceRawText(tokens, i, i + 1)}" exceeds the supported 0–240 range.`
        });
        i += 2;
        continue;
      }

      spans.push({
        kind: 'parsed_number',
        start: i,
        end: i,
        value: cur.numericValue,
        langTag: 'digit',
        rawText: cur.raw
      });
      i += 1;
      continue;
    }

    // Script-aware priority + fallback checks for verbal grammars
    const candidate =
      cur.script === 'te'
        ? consumeTeluguSpan(tokens, i)
        : cur.script === 'hi'
          ? consumeHindiSpan(tokens, i)
          : consumeTeluguSpan(tokens, i) ??
            consumeHindiSpan(tokens, i) ??
            consumeEnglishSpan(tokens, i);

    if (candidate) {
      spans.push(candidate);
      i = candidate.end + 1;
      continue;
    }

    i += 1;
  }

  return spans;
}
