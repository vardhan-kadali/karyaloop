import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialWorkflowState,
  entryPipelineReducer
} from '../src/state/entryPipeline';
import {
  AGE_MONTHS_MAX,
  AGE_YEARS_MAX,
  CHILD_NAME_MAX_LENGTH,
  createDraftId,
  HEIGHT_CM_MAX,
  parseDecimalInput,
  RAW_TRANSCRIPT_MAX_LENGTH,
  toCanonicalAgeMonths,
  validateChildName,
  validateGrowthFormInput,
  validateHeightCm,
  validateRawTranscript,
  validateWeightKg,
  WEIGHT_KG_MAX
} from '../src/utils/growthValidation';

const INITIAL_ID = '11111111-1111-4111-8111-111111111111';
const NEXT_ID = '22222222-2222-4222-8222-222222222222';

test('validateChildName enforces trimming and 1..80 char limits', () => {
  assert.deepEqual(validateChildName('  Demo Ananya  '), {
    ok: true,
    value: 'Demo Ananya'
  });

  const singleChar = validateChildName('A');
  assert.equal(singleChar.ok, true);

  const maxLen = 'X'.repeat(CHILD_NAME_MAX_LENGTH);
  assert.deepEqual(validateChildName(maxLen), { ok: true, value: maxLen });

  const empty = validateChildName('');
  assert.equal(empty.ok, false);
  if (!empty.ok) {
    assert.equal(empty.missing, true);
  }

  const spacesOnly = validateChildName('   \t\n  ');
  assert.equal(spacesOnly.ok, false);
  if (!spacesOnly.ok) {
    assert.equal(spacesOnly.missing, true);
  }

  const tooLong = validateChildName('X'.repeat(CHILD_NAME_MAX_LENGTH + 1));
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) {
    assert.equal(tooLong.missing, false);
  }
});

test('parseDecimalInput accepts positive decimals and rejects units, signs, and exponents', () => {
  assert.deepEqual(parseDecimalInput('11.5', 'Weight'), { ok: true, value: 11.5 });
  assert.deepEqual(parseDecimalInput('.5', 'Weight'), { ok: true, value: 0.5 });

  for (const invalid of ['0', '0.0', '-5', '+3', '12kg', '12abc', '1e3', 'NaN', 'Infinity', '.']) {
    const res = parseDecimalInput(invalid, 'Weight');
    assert.equal(res.ok, false, `Expected "${invalid}" to fail`);
    if (!res.ok) {
      assert.equal(res.missing, false);
    }
  }

  const missing = parseDecimalInput('   ', 'Weight');
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.missing, true);
  }
});

test('toCanonicalAgeMonths matches SPEC.md bounds and rounding rules', () => {
  assert.deepEqual(toCanonicalAgeMonths(18, 'months'), { ok: true, value: 18 });
  assert.deepEqual(toCanonicalAgeMonths(18.24, 'months'), { ok: true, value: 18.2 });
  assert.deepEqual(toCanonicalAgeMonths(18.26, 'months'), { ok: true, value: 18.3 });
  assert.deepEqual(toCanonicalAgeMonths(AGE_MONTHS_MAX, 'months'), {
    ok: true,
    value: AGE_MONTHS_MAX
  });

  for (const badMonths of [0, -1, 0.04, AGE_MONTHS_MAX + 0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const res = toCanonicalAgeMonths(badMonths, 'months');
    assert.equal(res.ok, false, `Expected months=${badMonths} to fail`);
  }

  assert.deepEqual(toCanonicalAgeMonths(2, 'years'), { ok: true, value: 24 });
  assert.deepEqual(toCanonicalAgeMonths(2.5, 'years'), { ok: true, value: 30 });
  assert.deepEqual(toCanonicalAgeMonths(0.5, 'years'), { ok: true, value: 6 });
  assert.deepEqual(toCanonicalAgeMonths(AGE_YEARS_MAX, 'years'), {
    ok: true,
    value: AGE_MONTHS_MAX
  });

  for (const badYears of [0, -0.5, 0.03, AGE_YEARS_MAX + 0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const res = toCanonicalAgeMonths(badYears, 'years');
    assert.equal(res.ok, false, `Expected years=${badYears} to fail`);
  }
});

test('validateWeightKg, validateHeightCm, and validateRawTranscript enforce SPEC.md limits', () => {
  assert.deepEqual(validateWeightKg('0.5'), { ok: true, value: 0.5 });
  assert.deepEqual(validateWeightKg(String(WEIGHT_KG_MAX)), {
    ok: true,
    value: WEIGHT_KG_MAX
  });
  assert.equal(validateWeightKg(String(WEIGHT_KG_MAX + 0.1)).ok, false);
  assert.equal(validateWeightKg('0').ok, false);

  assert.deepEqual(validateHeightCm('45.5'), { ok: true, value: 45.5 });
  assert.deepEqual(validateHeightCm(String(HEIGHT_CM_MAX)), {
    ok: true,
    value: HEIGHT_CM_MAX
  });
  assert.equal(validateHeightCm(String(HEIGHT_CM_MAX + 0.1)).ok, false);
  assert.equal(validateHeightCm('0').ok, false);

  assert.deepEqual(validateRawTranscript(''), { ok: true, value: '' });
  assert.deepEqual(validateRawTranscript('  '.repeat(5)), { ok: true, value: '' });
  assert.equal(validateRawTranscript('a'.repeat(RAW_TRANSCRIPT_MAX_LENGTH)).ok, true);
  assert.equal(validateRawTranscript('a'.repeat(RAW_TRANSCRIPT_MAX_LENGTH + 1)).ok, false);
});

test('validateGrowthFormInput reports missingFields and normalized outputs accurately', () => {
  const emptySummary = validateGrowthFormInput(
    {
      childName: '',
      ageInputValue: '',
      ageInputUnit: 'months',
      weightKg: '',
      heightCm: ''
    },
    ''
  );
  assert.equal(emptySummary.isValid, false);
  assert.deepEqual(emptySummary.missingFields, [
    'childName',
    'ageMonths',
    'weightKg',
    'heightCm'
  ]);
  assert.equal(emptySummary.normalized, null);

  const validSummary = validateGrowthFormInput(
    {
      childName: '  Demo Ravi  ',
      ageInputValue: '2.5',
      ageInputUnit: 'years',
      weightKg: '13.2',
      heightCm: '91.5'
    },
    '  Demo Ravi 2.5 years 13.2 kg 91.5 cm  '
  );
  assert.equal(validSummary.isValid, true);
  assert.deepEqual(validSummary.missingFields, []);
  assert.deepEqual(validSummary.normalized, {
    childName: 'Demo Ravi',
    ageMonths: 30,
    ageInputValue: 2.5,
    ageInputUnit: 'years',
    weightKg: 13.2,
    heightCm: 91.5,
    rawTranscript: 'Demo Ravi 2.5 years 13.2 kg 91.5 cm'
  });
});

test('entryPipelineReducer stays pure, tracks needs_review, and clears staged review on edits', () => {
  let state = createInitialWorkflowState(INITIAL_ID);
  assert.equal(state.status, 'idle');
  assert.equal(state.draftId, INITIAL_ID);
  assert.equal(state.validatedDraft, null);

  // Sending empty transcript raises inline prompt without touching structured fields
  state = entryPipelineReducer(state, { type: 'SUBMIT_TYPED_TRANSCRIPT' });
  assert.equal(state.transcriptSubmitted, false);
  assert.ok(state.errors.rawTranscript);

  // Sending valid typed transcript moves to needs_review without auto-guessing structured fields
  state = entryPipelineReducer(state, {
    type: 'UPDATE_TRANSCRIPT',
    rawTranscript: 'Demo Sita 2 years 11 kg 85 cm'
  });
  state = entryPipelineReducer(state, { type: 'SUBMIT_TYPED_TRANSCRIPT' });
  assert.equal(state.status, 'needs_review');
  assert.equal(state.transcriptSubmitted, true);
  assert.equal(state.formValues.childName, '');
  assert.equal(state.formValues.weightKg, '');

  // Failed validation keeps needs_review and populates missingFields
  state = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });
  assert.equal(state.status, 'needs_review');
  assert.equal(state.validatedDraft, null);
  assert.deepEqual(state.missingFields, ['childName', 'ageMonths', 'weightKg', 'heightCm']);

  // Filling all fields removes missingFields progressively and stages unconfirmed draft
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'childName',
    value: 'Demo Sita'
  });
  assert.deepEqual(state.missingFields, ['ageMonths', 'weightKg', 'heightCm']);

  state = entryPipelineReducer(state, { type: 'UPDATE_AGE_UNIT', ageInputUnit: 'years' });
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'ageInputValue',
    value: '2'
  });
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'weightKg',
    value: '11'
  });
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'heightCm',
    value: '85'
  });
  state = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });

  assert.equal(state.status, 'draft_validated_unconfirmed');
  assert.deepEqual(state.validatedDraft, {
    id: INITIAL_ID,
    childName: 'Demo Sita',
    ageMonths: 24,
    ageInputValue: 2,
    ageInputUnit: 'years',
    weightKg: 11,
    heightCm: 85,
    language: 'en',
    inputMode: 'typed',
    rawTranscript: 'Demo Sita 2 years 11 kg 85 cm',
    isDemoData: true,
    confirmed: false,
    saved: false
  });

  // Any subsequent edit clears staged draft status back to needs_review
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'weightKg',
    value: '11.2'
  });
  assert.equal(state.status, 'needs_review');
  assert.equal(state.priorReviewCleared, true);
  assert.equal(state.validatedDraft, null);

  // Language change preserves selected language across CLEAR_DRAFT when externally generated UUID is supplied
  state = entryPipelineReducer(state, { type: 'SET_LANGUAGE', language: 'te' });
  state = entryPipelineReducer(state, { type: 'CLEAR_DRAFT', draftId: NEXT_ID });
  assert.equal(state.status, 'idle');
  assert.equal(state.draftId, NEXT_ID);
  assert.equal(state.language, 'te');
  assert.equal(state.rawTranscript, '');
  assert.equal(state.formValues.childName, '');
  assert.equal(state.priorReviewCleared, false);
});

test('createDraftId returns a valid UUID v4 format', () => {
  const id = createDraftId();
  assert.match(
    id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  );
});
