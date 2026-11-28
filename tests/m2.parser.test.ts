import { describe, expect, it } from 'vitest';
import { parseGrowthTranscript } from '../src/parser/extractFields';
import {
  createInitialWorkflowState,
  entryPipelineReducer
} from '../src/state/entryPipeline';

const DRAFT_1 = '11111111-1111-4111-8111-111111111111';
const DRAFT_2 = '22222222-2222-4222-8222-222222222222';

describe('M2 Normalization & Decimal Rules (SPEC.md 3.1 + Decision #4)', () => {
  it('1. maps Telugu Unicode digits to ASCII digits', () => {
    const res = parseGrowthTranscript('Demo Aarav ౧౮ months ౧౧ kg ౮౫ cm');
    expect(res.ageMonths).toBe(18);
    expect(res.weightKg).toBe(11);
    expect(res.heightCm).toBe(85);
    expect(res.confidence).toBe('high');
  });

  it('2. maps Devanagari Unicode digits to ASCII digits', () => {
    const res = parseGrowthTranscript('रोहन १८ महीने ११ किग्रा ८५ सेमी');
    expect(res.childName).toBe('रोहन');
    expect(res.ageMonths).toBe(18);
    expect(res.weightKg).toBe(11);
    expect(res.heightCm).toBe(85);
    expect(res.confidence).toBe('high');
  });

  it('3. joins "point", "dashamlav", and "dot" strictly between digit tokens', () => {
    const res = parseGrowthTranscript('Ananya 2 years 11 point 5 kg 85 dot 2 cm');
    expect(res.weightKg).toBe(11.5);
    expect(res.heightCm).toBe(85.2);

    const dashamlav = parseGrowthTranscript('Ananya 2 years 11 dashamlav 4 kg 85 cm');
    expect(dashamlav.weightKg).toBe(11.4);
  });

  it('4. rejects spoken number-word decimal phrases without guessing partial weights', () => {
    const verbal = parseGrowthTranscript('Ananya 2 years eleven point five kg 85 cm');
    expect(verbal.weightKg).toBeNull();
    expect(verbal.missingFields).toContain('weightKg');
    expect(verbal.confidence).not.toBe('high');

    const mixed = parseGrowthTranscript('Ananya 2 years 11 point five kg 85 cm');
    expect(mixed.weightKg).toBeNull();
    expect(mixed.unassignedNumbers).not.toContain(11);
  });

  it('5. splits attached units across Latin, Telugu, and Devanagari scripts cleanly', () => {
    const te = parseGrowthTranscript('అనన్య 18నెలలు 11కిలోలు 85సెంమీ');
    expect(te.ageMonths).toBe(18);
    expect(te.weightKg).toBe(11);
    expect(te.heightCm).toBe(85);

    const hi = parseGrowthTranscript('रोहन 18महीने 11किग्रा 85सेमी');
    expect(hi.ageMonths).toBe(18);
    expect(hi.weightKg).toBe(11);
    expect(hi.heightCm).toBe(85);
  });
});

describe('M2 English Grammar (0–240 Bounded)', () => {
  it('6. parses English 0–19 and tens 20–99 (spaced & hyphenated)', () => {
    const res = parseGrowthTranscript('demo ravi twenty-four months nineteen kg eighty five cm');
    expect(res.childName).toBe('Demo Ravi');
    expect(res.ageMonths).toBe(24);
    expect(res.weightKg).toBe(19);
    expect(res.heightCm).toBe(85);
    expect(res.detectedLanguage).toBe('en');
    expect(res.confidence).toBe('high');
  });

  it('7. parses bare hundred, one hundred and N, and hundred twelve (100–199)', () => {
    expect(parseGrowthTranscript('Ananya hundred months 10 kg 85 cm').ageMonths).toBe(100);
    expect(parseGrowthTranscript('Ananya one hundred and five cm 2 years 12 kg').heightCm).toBe(105);
    expect(parseGrowthTranscript('Ananya hundred twelve cm 2 years 12 kg').heightCm).toBe(112);
  });

  it('8. parses English 200, 210, and boundary 240', () => {
    expect(parseGrowthTranscript('Ananya two hundred cm 2 years 12 kg').heightCm).toBe(200);
    expect(parseGrowthTranscript('Ananya two hundred ten months 30 kg 160 cm').ageMonths).toBe(210);
    expect(parseGrowthTranscript('Ananya two hundred forty months 40 kg 170 cm').ageMonths).toBe(240);
  });

  it('9. rejects English verbal numbers >= 241 and thousand+ without leaking 240/1', () => {
    const r241 = parseGrowthTranscript('Ananya two hundred forty one months 40 kg 170 cm');
    expect(r241.ageMonths).toBeNull();
    expect(r241.missingFields).toContain('ageMonths');
    expect(r241.unassignedNumbers).toEqual([]);
    expect(r241.confidence).toBe('partial');

    const r300 = parseGrowthTranscript('Ananya three hundred cm 2 years 12 kg');
    expect(r300.heightCm).toBeNull();
    expect(r300.unassignedNumbers).toEqual([]);

    const rThousand = parseGrowthTranscript('Ananya one thousand months 12 kg 85 cm');
    expect(rThousand.ageMonths).toBeNull();
    expect(rThousand.unassignedNumbers).toEqual([]);
  });
});

describe('M2 Telugu Grammar (0–240, 200–240 Oblique & Half-Units)', () => {
  it('10. parses Latin Telugu units, tens, and tens+unit compounds', () => {
    const res = parseGrowthTranscript(
      'Demo Sita vayasu moodu samvatsaralu baruvu muppai aidu kilo height tombhai rendu cm'
    );
    expect(res.childName).toBe('Demo Sita');
    expect(res.ageMonths).toBe(36);
    expect(res.weightKg).toBe(35);
    expect(res.heightCm).toBe(92);
    expect(res.confidence).toBe('high');
  });

  it('11. parses Unicode Telugu units, tens, compounds, and script name verbatim', () => {
    const res = parseGrowthTranscript(
      'పేరు అనన్య వయసు ఇరవై ఒకటి నెలలు బరువు పదిహేను కిలోలు ఎత్తు నూట ఎనభై సెంమీ'
    );
    expect(res.childName).toBe('అనన్య');
    expect(res.ageMonths).toBe(21);
    expect(res.weightKg).toBe(15);
    expect(res.heightCm).toBe(180);
    expect(res.detectedLanguage).toBe('te');
    expect(res.confidence).toBe('high');
  });

  it('12. parses Telugu 100–199 via okati? vanda/noota forms', () => {
    expect(parseGrowthTranscript('Ravi okati vanda cm 1 year 10 kg').heightCm).toBe(100);
    expect(parseGrowthTranscript('Ravi vanda padi cm 1 year 10 kg').heightCm).toBe(110);
    expect(parseGrowthTranscript('Ravi noota iravai cm 1 year 10 kg').heightCm).toBe(120);
  });

  it('13. parses exact Telugu 200 (rendu vandalu / రెండు వందలు)', () => {
    expect(parseGrowthTranscript('Ravi rendu vandalu months 10 kg 80 cm').ageMonths).toBe(200);
    expect(parseGrowthTranscript('రవి రెండు వందలు నెలలు 10 kg 80 cm').ageMonths).toBe(200);
  });

  it('14. parses Telugu strict oblique 201 (rendu vandala okati / రెండు వందల ఒకటి)', () => {
    expect(parseGrowthTranscript('Ravi rendu vandala okati cm 2 years 15 kg').heightCm).toBe(201);
    expect(parseGrowthTranscript('రవి రెండు వందల ఒకటి సెంమీ 2 years 15 kg').heightCm).toBe(201);
  });

  it('15. parses Telugu strict oblique 221 and 235', () => {
    expect(parseGrowthTranscript('Ravi rendu vandala iravai okati months 15 kg 90 cm').ageMonths).toBe(221);
    expect(parseGrowthTranscript('రవి రెండు వందల ముప్పై ఐదు నెలలు 15 kg 90 cm').ageMonths).toBe(235);
    expect(parseGrowthTranscript('Ravi rendu vandala muppai aidu months 15 kg 90 cm').ageMonths).toBe(235);
  });

  it('16. parses Telugu strict oblique boundary 240 (rendu vandala nalabhai)', () => {
    expect(parseGrowthTranscript('Ravi rendu vandala nalabhai months 15 kg 90 cm').ageMonths).toBe(240);
    expect(parseGrowthTranscript('రవి రెండు వందల నలభై నెలలు 15 kg 90 cm').ageMonths).toBe(240);
  });

  it('17. rejects Telugu 241 oblique without leaking 240 or 1', () => {
    const r = parseGrowthTranscript('Ravi rendu vandala nalabhai okati months 15 kg 90 cm');
    expect(r.ageMonths).toBeNull();
    expect(r.missingFields).toContain('ageMonths');
    expect(r.unassignedNumbers).toEqual([]);
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it('18. rejects undocumented Telugu 200+ variants (rendu vanda, vandalu + remainder, bare vandala)', () => {
    expect(parseGrowthTranscript('Ravi rendu vanda okati cm 2 years 15 kg').heightCm).toBeNull();
    expect(parseGrowthTranscript('Ravi rendu vandalu okati months 15 kg 90 cm').ageMonths).toBeNull();
    expect(parseGrowthTranscript('రవి రెండు వంద పది సెంమీ 2 years 15 kg').heightCm).toBeNull();
    expect(parseGrowthTranscript('రవి రెండు వందల సెంమీ 2 years 15 kg').heightCm).toBeNull();
  });

  it('19. parses ALL 12 Latin fused Telugu half-units (1.5–12.5) including 11.5 padakondunnara', () => {
    const latinStems: Array<[string, number]> = [
      ['okatinara', 1.5],
      ['rendunnara', 2.5],
      ['moodunnara', 3.5],
      ['nalugunnara', 4.5],
      ['aidunnara', 5.5],
      ['aarunnara', 6.5],
      ['edunnara', 7.5],
      ['enimidinnara', 8.5],
      ['tommidinnara', 9.5],
      ['padinara', 10.5],
      ['padakondunnara', 11.5],
      ['pannendunnara', 12.5]
    ];
    for (const [stem, expected] of latinStems) {
      const res = parseGrowthTranscript(`Demo Ananya ${stem} kg 2 years 85 cm`);
      expect(res.weightKg, `Failed for ${stem}`).toBe(expected);
    }
  });

  it('20. parses ALL 12 Unicode fused Telugu half-units (1.5–12.5) including 11.5 పదకొండున్నర', () => {
    const unicodeStems: Array<[string, number]> = [
      ['ఒకటిన్నర', 1.5],
      ['రెండున్నర', 2.5],
      ['మూడున్నర', 3.5],
      ['నాలుగున్నర', 4.5],
      ['ఐదున్నర', 5.5],
      ['ఆరున్నర', 6.5],
      ['ఏడున్నర', 7.5],
      ['ఎనిమిదిన్నర', 8.5],
      ['తొమ్మిదిన్నర', 9.5],
      ['పదిన్నర', 10.5],
      ['పదకొండున్నర', 11.5],
      ['పన్నెండున్నర', 12.5]
    ];
    for (const [stem, expected] of unicodeStems) {
      const res = parseGrowthTranscript(`అనన్య ${stem} కిలోలు 2 సంవత్సరాలు 85 సెంమీ`);
      expect(res.weightKg, `Failed for ${stem}`).toBe(expected);
    }
  });

  it('21. parses spaced Telugu half-units 1.5–20.5 (including padakondu nara, 11 nara, iravai nara)', () => {
    expect(parseGrowthTranscript('Ananya moodu nara years 12 kg 85 cm').ageInputValue).toBe(3.5);
    expect(parseGrowthTranscript('Ananya padakondu nara months 10 kg 80 cm').ageMonths).toBe(11.5);
    expect(parseGrowthTranscript('అనన్య పదకొండు న్నర నెలలు 10 kg 80 cm').ageMonths).toBe(11.5);
    expect(parseGrowthTranscript('Ananya 11 nara kg 2 years 85 cm').weightKg).toBe(11.5);
    expect(parseGrowthTranscript('Ananya iravai nara kg 5 years 110 cm').weightKg).toBe(20.5);
    expect(parseGrowthTranscript('అనన్య ఇరవై న్నర కిలోలు 5 years 110 cm').weightKg).toBe(20.5);
  });

  it('22. rejects fused Telugu half-units > 12.5 and spaced half-units > 20.5', () => {
    expect(parseGrowthTranscript('Ananya padamoodunnara years 15 kg 95 cm').ageMonths).toBeNull();
    expect(parseGrowthTranscript('అనన్య పదమూడున్నర కిలోలు 2 years 85 cm').weightKg).toBeNull();
    expect(parseGrowthTranscript('Ananya iravai okati nara kg 2 years 85 cm').weightKg).toBeNull();
    expect(parseGrowthTranscript('Ananya 21 nara kg 2 years 85 cm').weightKg).toBeNull();
  });

  it('23. keeps Telugu sunna/సున్నా unparsed per Decision #5 without absorbing into childName', () => {
    const latin = parseGrowthTranscript('Ananya sunna kg 2 years 85 cm');
    expect(latin.childName).toBe('Ananya');
    expect(latin.weightKg).toBeNull();
    expect(latin.warnings.length).toBeGreaterThan(0);

    const uni = parseGrowthTranscript('అనన్య సున్నా నెలలు 10 kg 80 cm');
    expect(uni.childName).toBe('అనన్య');
    expect(uni.ageMonths).toBeNull();
  });
});

describe('M2 Hindi Grammar (Enumerated 0–20, Multiples of 5, Bounded sau, dedh/dhai/saadhe)', () => {
  it('24. parses enumerated Hindi 1–20 in Latin & Devanagari scripts', () => {
    expect(parseGrowthTranscript('Rohan barah mahine pandrah kilo assi cm').ageMonths).toBe(12);
    expect(parseGrowthTranscript('Rohan unnees mahine chalis kilo ek sau bees cm').ageMonths).toBe(19);
    expect(parseGrowthTranscript('रोहन ग्यारह महीने बारह किग्रा अस्सी सेमी').ageMonths).toBe(11);
    expect(parseGrowthTranscript('रोहन उन्नीस महीने पांच किग्रा पचास सेमी').weightKg).toBe(5);
  });

  it('25. parses enumerated Hindi multiples of 5 (25–100) in Latin & Devanagari', () => {
    const r = parseGrowthTranscript('Meera pachchees months pachaas kg panchaanve cm');
    expect(r.ageMonths).toBe(25);
    expect(r.weightKg).toBe(50);
    expect(r.heightCm).toBe(95);

    const hi = parseGrowthTranscript('मीरा साठ महीने पच्चीस किग्रा सौ सेमी');
    expect(hi.ageMonths).toBe(60);
    expect(hi.weightKg).toBe(25);
    expect(hi.heightCm).toBe(100);
  });

  it('26. parses Hindi bounded sau composition 101–240', () => {
    expect(parseGrowthTranscript('Rohan ek sau paanch cm 2 saal 12 kilo').heightCm).toBe(105);
    expect(parseGrowthTranscript('रोहन एक सौ पांच सेमी 2 साल 12 किग्रा').heightCm).toBe(105);
    expect(parseGrowthTranscript('Meera sau das months 10 kg 80 cm').ageMonths).toBe(110);
    expect(parseGrowthTranscript('मीरा एक सौ बीस सेमी 2 साल 12 किग्रा').heightCm).toBe(120);
    expect(parseGrowthTranscript('Meera do sau months 20 kg 110 cm').ageMonths).toBe(200);
    expect(parseGrowthTranscript('Meera do sau das months 20 kg 110 cm').ageMonths).toBe(210);
    expect(parseGrowthTranscript('मीरा दो सौ चालीस महीने 20 किग्रा 110 सेमी').ageMonths).toBe(240);
  });

  it('27. parses Hindi dedh (1.5) and dhai (2.5) half-units in Latin & Devanagari', () => {
    const dedh = parseGrowthTranscript('रोहन डेढ़ साल ग्यारह किलो सौ सेमी');
    expect(dedh.ageInputValue).toBe(1.5);
    expect(dedh.ageInputUnit).toBe('years');
    expect(dedh.ageMonths).toBe(18);

    const dhai = parseGrowthTranscript('Rohan dhai saal das kilo assi cm');
    expect(dhai.ageInputValue).toBe(2.5);
    expect(dhai.ageMonths).toBe(30);
    expect(parseGrowthTranscript('Rohan ढाई saal dedh kilo 80 cm').weightKg).toBe(1.5);
  });

  it('28. parses ALL enumerated Hindi saadhe combinations 3.5–20.5', () => {
    const cases: Array<[string, number]> = [
      ['saadhe teen', 3.5],
      ['sadhe chaar', 4.5],
      ['saadhe char', 4.5],
      ['साढ़े पांच', 5.5],
      ['साढ़े पाँच', 5.5],
      ['saadhe chhah', 6.5],
      ['sadhe chhe', 6.5],
      ['साढ़े छे', 6.5],
      ['साढ़े ग्यारह', 11.5],
      ['saadhe barah', 12.5],
      ['saadhe 15', 15.5],
      ['साढ़े 19', 19.5],
      ['saadhe bees', 20.5],
      ['साढ़े 20', 20.5]
    ];
    for (const [phrase, expected] of cases) {
      const res = parseGrowthTranscript(`Meera ${phrase} kg 5 saal 110 cm`);
      expect(res.weightKg, `Failed for "${phrase}"`).toBe(expected);
    }
  });

  it('29. rejects unlisted Hindi intermediate words (ikkees, saintees, adsath) cleanly', () => {
    const r = parseGrowthTranscript('Meera ikkees mahine das kilo assi cm');
    expect(r.childName).toBe('Meera');
    expect(r.ageMonths).toBeNull();
    expect(r.missingFields).toContain('ageMonths');
    expect(r.confidence).toBe('partial');

    expect(parseGrowthTranscript('Meera saintees kilo 3 saal 90 cm').weightKg).toBeNull();
    expect(parseGrowthTranscript('Meera adsath cm 3 saal 12 kilo').heightCm).toBeNull();
  });

  it('30. rejects Hindi > 240 sau, unlisted sau remainders, and invalid saadhe', () => {
    expect(parseGrowthTranscript('Meera do sau paintalis mahine 12 kilo 90 cm').ageMonths).toBeNull();
    expect(parseGrowthTranscript('Meera teen sau months 12 kilo 90 cm').ageMonths).toBeNull();
    expect(parseGrowthTranscript('Meera ek sau ikkees cm 3 saal 12 kilo').heightCm).toBeNull();
    expect(parseGrowthTranscript('Meera saadhe ek saal 10 kilo 80 cm').ageMonths).toBeNull();
    expect(parseGrowthTranscript('Meera saadhe do saal 10 kilo 80 cm').ageMonths).toBeNull();
    expect(parseGrowthTranscript('Meera saadhe 21 kg 3 saal 90 cm').weightKg).toBeNull();
    expect(parseGrowthTranscript('Meera saadhe ikkees kg 3 saal 90 cm').weightKg).toBeNull();
  });

  it('31. avoids false Hindi "do" (2) extraction on English phrases like "please do check"', () => {
    const res = parseGrowthTranscript('please do check Demo Ananya 2 years 12 kg 85 cm');
    expect(res.unassignedNumbers).toEqual([]);
    expect(res.ageMonths).toBe(24);
  });
});

describe('M2 Field Extraction Rules, Bounds, Conversions & No-Guess Policy', () => {
  it('32. excludes standalone English "weight" cue per Decision #2', () => {
    const res = parseGrowthTranscript('Demo Raju, age 2 years, weight 12, height 85 cm');
    expect(res.childName).toBe('Demo Raju');
    expect(res.ageMonths).toBe(24);
    expect(res.weightKg).toBeNull();
    expect(res.heightCm).toBe(85);
    expect(res.unassignedNumbers).toEqual([12]);
    expect(res.confidence).toBe('partial');
  });

  it('33. honors Telugu baruvu and Hindi wajan/वजन without trailing kg cue', () => {
    expect(parseGrowthTranscript('Raju baruvu 12 height 85 age 2').weightKg).toBe(12);
    expect(parseGrowthTranscript('Raju वजन 12 ऊंचाई 85 उम्र 2').weightKg).toBe(12);
  });

  it('34. applies Decision #3: explicit unit overrides generic age label; bare label defaults to years', () => {
    const explicit = parseGrowthTranscript('Ananya age 18 months 10 kg 80 cm');
    expect(explicit.ageInputUnit).toBe('months');
    expect(explicit.ageMonths).toBe(18);

    const bare = parseGrowthTranscript('Ananya age 3 14 kg 95 cm');
    expect(bare.ageInputUnit).toBe('years');
    expect(bare.ageMonths).toBe(36);

    const outOfRange = parseGrowthTranscript('Ananya age 25 14 kg 95 cm');
    expect(outOfRange.ageMonths).toBeNull();
    expect(outOfRange.confidence).toBe('low');
  });

  it('35. converts grams (/1000) and meters (<3, non-age context -> *100)', () => {
    const res = parseGrowthTranscript('child name is demo kavya 1.2 years 8500 g 0.92 m');
    expect(res.childName).toBe('Demo Kavya');
    expect(res.ageMonths).toBe(14);
    expect(res.weightKg).toBe(8.5);
    expect(res.heightCm).toBe(92);
    expect(res.confidence).toBe('high');
  });

  it('36. applies fractional-year rounding (0.5, 1.2, 1.5, 3.5) and rejects 0.01 years (0 months)', () => {
    expect(parseGrowthTranscript('A 0.5 years 6 kg 60 cm').ageMonths).toBe(6);
    expect(parseGrowthTranscript('A 1.2 years 9 kg 75 cm').ageMonths).toBe(14);
    expect(parseGrowthTranscript('A 1.5 years 10 kg 80 cm').ageMonths).toBe(18);
    expect(parseGrowthTranscript('A 3.5 years 14 kg 95 cm').ageMonths).toBe(42);

    const tiny = parseGrowthTranscript('Ananya 0.01 years 4 kg 50 cm');
    expect(tiny.ageMonths).toBeNull();
    expect(tiny.confidence).toBe('low');
  });

  it('37. strips filler words cleanly and preserves initials without spurious unit binding', () => {
    const filler = parseGrowthTranscript('baby 2 years 12 kg 85 cm');
    expect(filler.childName).toBeNull();
    expect(filler.missingFields).toContain('childName');

    const initials = parseGrowthTranscript('K Y Ananya 2 years 12 kg 85 cm');
    expect(initials.childName).toBe('K Y Ananya');
    expect(initials.ageMonths).toBe(24);
    expect(initials.heightCm).toBe(85);
  });

  it('38. enforces strict no-guess on unlabeled numbers ("Raju 3 12 92")', () => {
    const res = parseGrowthTranscript('Raju 3 12 92');
    expect(res.childName).toBe('Raju');
    expect(res.ageMonths).toBeNull();
    expect(res.weightKg).toBeNull();
    expect(res.heightCm).toBeNull();
    expect(res.unassignedNumbers).toEqual([3, 12, 92]);
    expect(res.missingFields).toEqual(['ageMonths', 'weightKg', 'heightCm']);
    expect(res.confidence).toBe('low');
  });

  it('39. flags duplicate field measurements and extra unassigned numbers (confidence !== high)', () => {
    const dupWeight = parseGrowthTranscript('Ananya 2 years 12 kg 14 kg 85 cm');
    expect(dupWeight.weightKg).toBe(12);
    expect(dupWeight.unassignedNumbers).toEqual([14]);
    expect(dupWeight.confidence).toBe('partial');

    const extraNum = parseGrowthTranscript('Ananya 2 years 12 kg 85 cm 7');
    expect(extraNum.unassignedNumbers).toEqual([7]);
    expect(extraNum.confidence).toBe('partial');
  });

  it('40. sets confidence=low on out-of-bounds measurements, garbage text, and code-switched mixed detection', () => {
    const oob = parseGrowthTranscript('Ananya 2 years 120 kg 240 cm');
    expect(oob.weightKg).toBeNull();
    expect(oob.heightCm).toBeNull();
    expect(oob.confidence).toBe('low');

    const garbage = parseGrowthTranscript('xyz foo bar ???');
    expect(garbage.confidence).toBe('low');
    expect(garbage.missingFields).toEqual(['ageMonths', 'weightKg', 'heightCm']);

    const mixed = parseGrowthTranscript(
      'Demo Ananya రెండున్నర years పదకొండున్నర kg నూట ఇరవై cm'
    );
    expect(mixed.detectedLanguage).toBe('mixed');
    expect(mixed.ageMonths).toBe(30);
    expect(mixed.weightKg).toBe(11.5);
    expect(mixed.heightCm).toBe(120);
    expect(mixed.confidence).toBe('high');
    expect(mixed.parserSource).toBe('rule_based');
    expect(mixed).toEqual(
      parseGrowthTranscript('Demo Ananya రెండున్నర years పదకొండున్నర kg నూట ఇరవై cm')
    );
  });
});

describe('M2 Reducer Integration & Safeguards (entryPipelineReducer)', () => {
  it('41. populates extracted fields on EXTRACT_TRANSCRIPT and stays in needs_review (never confirms/saves)', () => {
    let state = createInitialWorkflowState(DRAFT_1);
    state = entryPipelineReducer(state, {
      type: 'UPDATE_TRANSCRIPT',
      rawTranscript: 'Demo Sita 2.5 years 13.2 kg 91.5 cm'
    });
    state = entryPipelineReducer(state, { type: 'EXTRACT_TRANSCRIPT' });

    expect(state.status).toBe('needs_review');
    expect(state.validatedDraft).toBeNull();
    expect(state.formValues).toEqual({
      childName: 'Demo Sita',
      ageInputValue: '2.5',
      ageInputUnit: 'years',
      weightKg: '13.2',
      heightCm: '91.5'
    });
    expect(state.parsedResult?.confidence).toBe('high');

    state = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });
    expect(state.status).toBe('draft_validated_unconfirmed');
    expect(state.validatedDraft?.confirmed).toBe(false);
    expect(state.validatedDraft?.saved).toBe(false);
  });

  it('42. preserves manually entered fields on conflict, downgrades high confidence, and resets via CLEAR_DRAFT', () => {
    let state = createInitialWorkflowState(DRAFT_1);
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'childName',
      value: 'Manual Priya'
    });
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '14.5'
    });
    state = entryPipelineReducer(state, {
      type: 'UPDATE_TRANSCRIPT',
      rawTranscript: 'Demo Sita 2.5 years 11 kg 90 cm'
    });
    state = entryPipelineReducer(state, { type: 'EXTRACT_TRANSCRIPT' });

    expect(state.status).toBe('needs_review');
    expect(state.formValues.childName).toBe('Manual Priya');
    expect(state.formValues.weightKg).toBe('14.5');
    expect(state.formValues.ageInputValue).toBe('2.5');
    expect(state.formValues.heightCm).toBe('90');
    expect(state.extractionConflicts.length).toBe(2);
    expect(state.parsedResult?.confidence).toBe('partial');

    state = entryPipelineReducer(state, { type: 'CLEAR_DRAFT', draftId: DRAFT_2 });
    expect(state.status).toBe('idle');
    expect(state.draftId).toBe(DRAFT_2);
    expect(state.parsedResult).toBeNull();
    expect(state.extractionConflicts).toEqual([]);
  });
});
