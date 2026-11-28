import { parseGrowthTranscript } from '../parser/extractFields';
import type {
  AgeUnit,
  AppLanguage,
  FieldValidationErrors,
  FormErrorFieldKey,
  GrowthEntryWorkflowState,
  GrowthFieldKey,
  GrowthFormValues,
  InputMode,
  ParsedGrowthFields
} from '../types/growth';
import {
  validateGrowthFormInput,
  validateRawTranscript
} from '../utils/growthValidation';
import { mergeSpokenTranscript } from '../voice/speechController';

export type EditableTextField = Exclude<keyof GrowthFormValues, 'ageInputUnit'>;

export type EntryPipelineAction =
  | { type: 'SET_LANGUAGE'; language: AppLanguage }
  | { type: 'UPDATE_TRANSCRIPT'; rawTranscript: string }
  | { type: 'SUBMIT_TYPED_TRANSCRIPT' }
  | { type: 'EXTRACT_TRANSCRIPT' }
  | { type: 'APPLY_VOICE_TRANSCRIPT'; spokenTranscript: string }
  | { type: 'APPLY_SAMPLE_CLIP'; transcript: string; language: AppLanguage }
  | { type: 'UPDATE_FIELD'; field: EditableTextField; value: string }
  | { type: 'UPDATE_AGE_UNIT'; ageInputUnit: AgeUnit }
  | { type: 'VALIDATE_AND_STAGE_REVIEW' }
  | { type: 'CLEAR_DRAFT'; draftId: string };

const INITIAL_FORM_VALUES: GrowthFormValues = {
  childName: '',
  ageInputValue: '',
  ageInputUnit: 'months',
  weightKg: '',
  heightCm: ''
};

const INITIAL_MANUAL_FIELDS: Record<GrowthFieldKey, boolean> = {
  childName: false,
  ageMonths: false,
  weightKg: false,
  heightCm: false
};

export function createInitialWorkflowState(
  draftId: string,
  language: AppLanguage = 'en'
): GrowthEntryWorkflowState {
  return {
    draftId,
    status: 'idle',
    language,
    inputMode: 'typed',
    rawTranscript: '',
    formValues: { ...INITIAL_FORM_VALUES },
    manualFields: { ...INITIAL_MANUAL_FIELDS },
    parsedResult: null,
    extractionConflicts: [],
    errors: {},
    missingFields: [],
    validationAttempted: false,
    transcriptSubmitted: false,
    priorReviewCleared: false,
    validatedDraft: null
  };
}

function omitErrorKey(
  errors: FieldValidationErrors,
  key: FormErrorFieldKey
): FieldValidationErrors {
  if (!(key in errors)) {
    return errors;
  }
  const next = { ...errors };
  delete next[key];
  return next;
}

function mapFormFieldToErrorKey(field: EditableTextField): FormErrorFieldKey {
  if (field === 'ageInputValue') {
    return 'ageMonths';
  }
  return field;
}

function deriveEmptyRequiredFields(formValues: GrowthFormValues): GrowthFieldKey[] {
  const missing: GrowthFieldKey[] = [];
  if (formValues.childName.trim().length === 0) {
    missing.push('childName');
  }
  if (formValues.ageInputValue.trim().length === 0) {
    missing.push('ageMonths');
  }
  if (formValues.weightKg.trim().length === 0) {
    missing.push('weightKg');
  }
  if (formValues.heightCm.trim().length === 0) {
    missing.push('heightCm');
  }
  return missing;
}

function updateMissingFieldsOnEdit(
  state: GrowthEntryWorkflowState,
  field: EditableTextField,
  value: string
): GrowthFieldKey[] {
  if (!state.validationAttempted && !state.parsedResult) {
    return state.missingFields;
  }
  const mappedKey = mapFormFieldToErrorKey(field);
  if (mappedKey === 'rawTranscript') {
    return state.missingFields;
  }
  const hasValue = value.trim().length > 0;
  if (hasValue) {
    return state.missingFields.filter((item) => item !== mappedKey);
  }
  return state.missingFields.includes(mappedKey)
    ? state.missingFields
    : [...state.missingFields, mappedKey];
}

function numbersRoughlyEqual(rawStr: string, extractedNum: number): boolean {
  const parsed = Number(rawStr.trim());
  return Number.isFinite(parsed) && Math.abs(parsed - extractedNum) < 1e-6;
}

function reconcileParsedFieldsWithForm(
  state: GrowthEntryWorkflowState,
  parsed: ParsedGrowthFields
): {
  nextForm: GrowthFormValues;
  nextErrors: FieldValidationErrors;
  conflicts: string[];
  effectiveParsed: ParsedGrowthFields;
} {
  const nextForm: GrowthFormValues = { ...state.formValues };
  let nextErrors: FieldValidationErrors = omitErrorKey(state.errors, 'rawTranscript');
  const conflicts: string[] = [];

  const manualName = state.formValues.childName.trim();
  if (state.manualFields.childName && manualName.length > 0) {
    if (
      parsed.childName !== null &&
      manualName.toLowerCase() !== parsed.childName.trim().toLowerCase()
    ) {
      conflicts.push(
        `Preserved manual Child Name "${manualName}" instead of extracted "${parsed.childName}".`
      );
    }
  } else if (parsed.childName !== null) {
    nextForm.childName = parsed.childName;
    nextErrors = omitErrorKey(nextErrors, 'childName');
  }

  const manualAge = state.formValues.ageInputValue.trim();
  if (state.manualFields.ageMonths && manualAge.length > 0) {
    if (parsed.ageInputValue !== null && parsed.ageInputUnit !== null) {
      const sameUnit = state.formValues.ageInputUnit === parsed.ageInputUnit;
      const sameVal = numbersRoughlyEqual(manualAge, parsed.ageInputValue);
      if (!sameUnit || !sameVal) {
        conflicts.push(
          `Preserved manual Age (${manualAge} ${state.formValues.ageInputUnit}) instead of extracted (${parsed.ageInputValue} ${parsed.ageInputUnit}).`
        );
      }
    }
  } else if (parsed.ageInputValue !== null && parsed.ageInputUnit !== null) {
    nextForm.ageInputValue = String(parsed.ageInputValue);
    nextForm.ageInputUnit = parsed.ageInputUnit;
    nextErrors = omitErrorKey(nextErrors, 'ageMonths');
  }

  const manualWeight = state.formValues.weightKg.trim();
  if (state.manualFields.weightKg && manualWeight.length > 0) {
    if (
      parsed.weightKg !== null &&
      !numbersRoughlyEqual(manualWeight, parsed.weightKg)
    ) {
      conflicts.push(
        `Preserved manual Weight (${manualWeight} kg) instead of extracted (${parsed.weightKg} kg).`
      );
    }
  } else if (parsed.weightKg !== null) {
    nextForm.weightKg = String(parsed.weightKg);
    nextErrors = omitErrorKey(nextErrors, 'weightKg');
  }

  const manualHeight = state.formValues.heightCm.trim();
  if (state.manualFields.heightCm && manualHeight.length > 0) {
    if (
      parsed.heightCm !== null &&
      !numbersRoughlyEqual(manualHeight, parsed.heightCm)
    ) {
      conflicts.push(
        `Preserved manual Height (${manualHeight} cm) instead of extracted (${parsed.heightCm} cm).`
      );
    }
  } else if (parsed.heightCm !== null) {
    nextForm.heightCm = String(parsed.heightCm);
    nextErrors = omitErrorKey(nextErrors, 'heightCm');
  }

  const effectiveWarnings =
    conflicts.length > 0 ? [...parsed.warnings, ...conflicts] : parsed.warnings;

  const effectiveConfidence =
    conflicts.length > 0 && parsed.confidence === 'high'
      ? 'partial'
      : parsed.confidence;

  return {
    nextForm,
    nextErrors,
    conflicts,
    effectiveParsed: {
      ...parsed,
      confidence: effectiveConfidence,
      warnings: effectiveWarnings
    }
  };
}

function applyTranscriptParsing(
  state: GrowthEntryWorkflowState,
  targetTranscript: string,
  targetInputMode: InputMode,
  targetLanguage: AppLanguage,
  emptyErrorMessage: string
): GrowthEntryWorkflowState {
  const clearedReview = state.status === 'draft_validated_unconfirmed';
  const trimmed = targetTranscript.trim();

  if (trimmed.length === 0) {
    return {
      ...state,
      language: targetLanguage,
      status: clearedReview ? 'needs_review' : state.status,
      priorReviewCleared: clearedReview || state.priorReviewCleared,
      validatedDraft: clearedReview ? null : state.validatedDraft,
      parsedResult: null,
      extractionConflicts: [],
      transcriptSubmitted: false,
      errors: {
        ...state.errors,
        rawTranscript: emptyErrorMessage
      }
    };
  }

  const transcriptRes = validateRawTranscript(targetTranscript);
  if (!transcriptRes.ok) {
    return {
      ...state,
      language: targetLanguage,
      inputMode: targetInputMode,
      rawTranscript: targetTranscript,
      status: 'needs_review',
      priorReviewCleared: clearedReview || state.priorReviewCleared,
      validatedDraft: null,
      parsedResult: null,
      extractionConflicts: [],
      transcriptSubmitted: false,
      errors: {
        ...state.errors,
        rawTranscript: transcriptRes.error
      }
    };
  }

  const parsed = parseGrowthTranscript(targetTranscript, targetLanguage);
  const { nextForm, nextErrors, conflicts, effectiveParsed } =
    reconcileParsedFieldsWithForm(state, parsed);

  return {
    ...state,
    status: 'needs_review',
    language: targetLanguage,
    inputMode: targetInputMode,
    rawTranscript: targetTranscript,
    formValues: nextForm,
    parsedResult: effectiveParsed,
    extractionConflicts: conflicts,
    missingFields: deriveEmptyRequiredFields(nextForm),
    transcriptSubmitted: true,
    priorReviewCleared: clearedReview || state.priorReviewCleared,
    validatedDraft: null,
    errors: nextErrors
  };
}

/**
 * Pure reducer managing M1–M3 typed, voice, sample-clip parsing and structured form states.
 * Never confirms or saves automatically; edits always revert staged review to needs_review.
 */
export function entryPipelineReducer(
  state: GrowthEntryWorkflowState,
  action: EntryPipelineAction
): GrowthEntryWorkflowState {
  switch (action.type) {
    case 'SET_LANGUAGE': {
      const clearedReview = state.status === 'draft_validated_unconfirmed';
      return {
        ...state,
        language: action.language,
        status: clearedReview ? 'needs_review' : state.status,
        priorReviewCleared: clearedReview || state.priorReviewCleared,
        validatedDraft: clearedReview ? null : state.validatedDraft
      };
    }

    case 'UPDATE_TRANSCRIPT': {
      const clearedReview = state.status === 'draft_validated_unconfirmed';
      return {
        ...state,
        rawTranscript: action.rawTranscript,
        inputMode: 'typed',
        transcriptSubmitted: false,
        status: clearedReview ? 'needs_review' : state.status,
        priorReviewCleared: clearedReview || state.priorReviewCleared,
        validatedDraft: clearedReview ? null : state.validatedDraft,
        errors: omitErrorKey(state.errors, 'rawTranscript')
      };
    }

    case 'SUBMIT_TYPED_TRANSCRIPT': {
      const clearedReview = state.status === 'draft_validated_unconfirmed';
      const trimmed = state.rawTranscript.trim();

      if (trimmed.length === 0) {
        return {
          ...state,
          status: clearedReview ? 'needs_review' : state.status,
          priorReviewCleared: clearedReview || state.priorReviewCleared,
          validatedDraft: clearedReview ? null : state.validatedDraft,
          transcriptSubmitted: false,
          errors: {
            ...state.errors,
            rawTranscript:
              'Enter a growth note before sending to review, or fill the structured fields directly.'
          }
        };
      }

      const transcriptRes = validateRawTranscript(state.rawTranscript);
      if (!transcriptRes.ok) {
        return {
          ...state,
          status: 'needs_review',
          priorReviewCleared: clearedReview || state.priorReviewCleared,
          validatedDraft: null,
          transcriptSubmitted: false,
          errors: {
            ...state.errors,
            rawTranscript: transcriptRes.error
          }
        };
      }

      return {
        ...state,
        status: 'needs_review',
        inputMode: 'typed',
        transcriptSubmitted: true,
        priorReviewCleared: clearedReview || state.priorReviewCleared,
        validatedDraft: null,
        errors: omitErrorKey(state.errors, 'rawTranscript')
      };
    }

    case 'EXTRACT_TRANSCRIPT':
      return applyTranscriptParsing(
        state,
        state.rawTranscript,
        state.inputMode === 'typed' ? 'typed' : state.inputMode,
        state.language,
        'Enter a growth note before extracting fields, or fill the structured fields directly.'
      );

    case 'APPLY_VOICE_TRANSCRIPT': {
      const merged = mergeSpokenTranscript(
        state.rawTranscript,
        action.spokenTranscript
      );
      return applyTranscriptParsing(
        state,
        merged,
        'voice',
        state.language,
        'No speech transcript captured. Tap Start Mic and speak clearly, or type below.'
      );
    }

    case 'APPLY_SAMPLE_CLIP':
      return applyTranscriptParsing(
        state,
        action.transcript,
        'sample_clip',
        action.language,
        'Sample clip transcript is empty.'
      );

    case 'UPDATE_FIELD': {
      const clearedReview = state.status === 'draft_validated_unconfirmed';
      const errorKey = mapFormFieldToErrorKey(action.field);
      const nextManualFields =
        errorKey === 'rawTranscript'
          ? state.manualFields
          : {
              ...state.manualFields,
              [errorKey]: action.value.trim().length > 0
            };

      return {
        ...state,
        status: 'needs_review',
        inputMode:
          state.rawTranscript.trim().length > 0 ? state.inputMode : 'typed',
        priorReviewCleared: clearedReview || state.priorReviewCleared,
        validatedDraft: null,
        manualFields: nextManualFields,
        formValues: {
          ...state.formValues,
          [action.field]: action.value
        },
        errors: omitErrorKey(state.errors, errorKey),
        missingFields: updateMissingFieldsOnEdit(state, action.field, action.value)
      };
    }

    case 'UPDATE_AGE_UNIT': {
      const clearedReview = state.status === 'draft_validated_unconfirmed';

      return {
        ...state,
        status: 'needs_review',
        inputMode:
          state.rawTranscript.trim().length > 0 ? state.inputMode : 'typed',
        priorReviewCleared: clearedReview || state.priorReviewCleared,
        validatedDraft: null,
        manualFields: {
          ...state.manualFields,
          ageMonths: state.formValues.ageInputValue.trim().length > 0
        },
        formValues: {
          ...state.formValues,
          ageInputUnit: action.ageInputUnit
        },
        errors: omitErrorKey(state.errors, 'ageMonths')
      };
    }

    case 'VALIDATE_AND_STAGE_REVIEW': {
      const summary = validateGrowthFormInput(state.formValues, state.rawTranscript);

      if (!summary.isValid || !summary.normalized) {
        return {
          ...state,
          status: 'needs_review',
          validationAttempted: true,
          errors: summary.errors,
          missingFields: summary.missingFields,
          validatedDraft: null
        };
      }

      return {
        ...state,
        status: 'draft_validated_unconfirmed',
        validationAttempted: true,
        errors: {},
        missingFields: [],
        priorReviewCleared: false,
        validatedDraft: {
          id: state.draftId,
          childName: summary.normalized.childName,
          ageMonths: summary.normalized.ageMonths,
          ageInputValue: summary.normalized.ageInputValue,
          ageInputUnit: summary.normalized.ageInputUnit,
          weightKg: summary.normalized.weightKg,
          heightCm: summary.normalized.heightCm,
          language: state.language,
          inputMode: state.inputMode,
          rawTranscript: summary.normalized.rawTranscript,
          isDemoData: true,
          confirmed: false,
          saved: false
        }
      };
    }

    case 'CLEAR_DRAFT':
      return createInitialWorkflowState(action.draftId, state.language);

    default: {
      const exhaustiveCheck: never = action;
      return exhaustiveCheck;
    }
  }
}
