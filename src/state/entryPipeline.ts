import { parseGrowthTranscript } from '../parser/extractFields';
import { evaluateDemoScreening } from '../screening/demoScreening';
import {
  buildCorrectedGrowthRecord,
  buildGrowthRecord,
  extractServerUpdatedAtFromError,
  hasCorrectedContentChanges,
  validateCorrectedRecordCandidate,
  validatePrePersistRecord
} from '../storage/growthStorage';
import type {
  AgeUnit,
  AppLanguage,
  ConfirmationMethod,
  CorrectionTargetMetadata,
  DraftReadbackState,
  EntryPipelineStatus,
  FieldValidationErrors,
  FormErrorFieldKey,
  GrowthEntryWorkflowState,
  GrowthFieldKey,
  GrowthFormValues,
  GrowthRecord,
  InputMode,
  LlmProviderName,
  LlmSuggestionMeta,
  ParsedGrowthFields,
  ReadbackOutcome,
  SaveFailureCode,
  VoiceLocaleCode
} from '../types/growth';
import {
  parseStrictUtcMs,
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
  | {
      type: 'APPLY_EXTERNAL_EXTRACTION';
      parsed: ParsedGrowthFields;
      sourceTranscript: string;
      targetDraftId: string;
      provider: LlmProviderName;
      model: string;
    }
  | { type: 'APPLY_VOICE_TRANSCRIPT'; spokenTranscript: string }
  | { type: 'APPLY_SAMPLE_CLIP'; transcript: string; language: AppLanguage }
  | { type: 'UPDATE_FIELD'; field: EditableTextField; value: string }
  | { type: 'UPDATE_AGE_UNIT'; ageInputUnit: AgeUnit }
  | { type: 'SET_DEMO_REVIEW_REQUESTED'; demoReviewRequested: boolean }
  | { type: 'VALIDATE_AND_STAGE_REVIEW' }
  | { type: 'START_READBACK'; readbackText: string }
  | {
      type: 'COMPLETE_READBACK';
      outcome: Exclude<ReadbackOutcome, 'idle' | 'speaking' | 'cancelled'>;
      reason: string | null;
      voiceLangUsed: VoiceLocaleCode | null;
    }
  | {
      type: 'CONFIRM_DRAFT';
      method: ConfirmationMethod;
      keyword: string | null;
      confirmedAt: string;
    }
  | { type: 'REJECT_CONFIRMATION'; keyword?: string | null }
  | { type: 'START_SAVE' }
  | { type: 'SAVE_SUCCEEDED'; savedRecord: GrowthRecord; nextDraftId: string }
  | { type: 'SAVE_FAILED'; error: string; conflictType?: SaveFailureCode }
  | { type: 'RETRY_SAVE' }
  | { type: 'EDIT_SAVE_ERROR_DRAFT' }
  | { type: 'START_CORRECTION'; record: GrowthRecord }
  | { type: 'CANCEL_CORRECTION'; draftId: string }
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

const INITIAL_READBACK_STATE: DraftReadbackState = {
  text: null,
  outcome: 'idle',
  reason: null,
  voiceLangUsed: null
};

function isStagedOrConfirmedStatus(status: EntryPipelineStatus): boolean {
  return (
    status === 'draft_validated_unconfirmed' ||
    status === 'speaking_readback' ||
    status === 'awaiting_confirmation' ||
    status === 'confirmed_unsaved' ||
    status === 'save_error'
  );
}

function isStaleCorrectionConflict(state: GrowthEntryWorkflowState): boolean {
  return (
    state.status === 'save_error' && state.saveErrorCode === 'STALE_CORRECTION'
  );
}

function isLockedAgainstMutation(state: GrowthEntryWorkflowState): boolean {
  return (
    state.status === 'saving' ||
    state.status === 'saved_local' ||
    isStaleCorrectionConflict(state)
  );
}

function parseOptionalFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function withUpdatedCorrectionEdits(
  correctionTarget: CorrectionTargetMetadata | null,
  formValues: GrowthFormValues,
  rawTranscript: string
): CorrectionTargetMetadata | null {
  if (!correctionTarget) {
    return null;
  }
  const ageVal = parseOptionalFiniteNumber(formValues.ageInputValue);
  const weightVal = parseOptionalFiniteNumber(formValues.weightKg);
  const heightVal = parseOptionalFiniteNumber(formValues.heightCm);
  const hasFieldEdits =
    ageVal === null || weightVal === null || heightVal === null
      ? true
      : hasCorrectedContentChanges(
          {
            childName: formValues.childName,
            ageInputValue: ageVal,
            ageInputUnit: formValues.ageInputUnit,
            weightKg: weightVal,
            heightCm: heightVal,
            rawTranscript
          },
          correctionTarget.originalRecord
        );
  return {
    ...correctionTarget,
    hasFieldEdits
  };
}

/**
 * Synchronous ref-backed mutex ensuring same-tick double taps or voice+button races
 * cannot invoke confirmation/save twice, while always releasing in finally.
 */
export async function runWithExclusiveLock<T>(
  lockRef: { current: boolean },
  fn: () => Promise<T> | T
): Promise<{ executed: true; value: T } | { executed: false }> {
  if (lockRef.current) {
    return { executed: false };
  }
  lockRef.current = true;
  try {
    const value = await fn();
    return { executed: true, value };
  } finally {
    lockRef.current = false;
  }
}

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
    llmSuggestionMeta: null,
    extractionConflicts: [],
    errors: {},
    missingFields: [],
    validationAttempted: false,
    transcriptSubmitted: false,
    priorReviewCleared: false,
    demoReviewRequested: false,
    demoScreening: null,
    validatedDraft: null,
    readback: { ...INITIAL_READBACK_STATE },
    confirmation: null,
    pendingRecord: null,
    lastSavedRecord: null,
    saveError: null,
    saveErrorCode: null,
    rejectionNote: null,
    correctionTarget: null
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

function finalizeParsedReviewTransition(
  state: GrowthEntryWorkflowState,
  targetTranscript: string,
  targetInputMode: InputMode,
  targetLanguage: AppLanguage,
  parsed: ParsedGrowthFields,
  llmSuggestionMeta: LlmSuggestionMeta | null,
  clearedReview: boolean
): GrowthEntryWorkflowState {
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
    llmSuggestionMeta,
    extractionConflicts: conflicts,
    missingFields: deriveEmptyRequiredFields(nextForm),
    transcriptSubmitted: true,
    priorReviewCleared: clearedReview || state.priorReviewCleared,
    demoScreening: null,
    validatedDraft: null,
    readback: { ...INITIAL_READBACK_STATE },
    confirmation: null,
    pendingRecord: null,
    saveError: null,
    saveErrorCode: null,
    rejectionNote: null,
    correctionTarget: withUpdatedCorrectionEdits(
      state.correctionTarget,
      nextForm,
      targetTranscript
    ),
    errors: nextErrors
  };
}

function applyTranscriptParsing(
  state: GrowthEntryWorkflowState,
  targetTranscript: string,
  targetInputMode: InputMode,
  targetLanguage: AppLanguage,
  emptyErrorMessage: string
): GrowthEntryWorkflowState {
  if (isLockedAgainstMutation(state)) {
    return state;
  }
  const clearedReview = isStagedOrConfirmedStatus(state.status);
  const trimmed = targetTranscript.trim();

  if (trimmed.length === 0) {
    return {
      ...state,
      language: targetLanguage,
      status: clearedReview ? 'needs_review' : state.status,
      priorReviewCleared: clearedReview || state.priorReviewCleared,
      demoScreening: clearedReview ? null : state.demoScreening,
      validatedDraft: clearedReview ? null : state.validatedDraft,
      readback: clearedReview ? { ...INITIAL_READBACK_STATE } : state.readback,
      confirmation: clearedReview ? null : state.confirmation,
      pendingRecord: clearedReview ? null : state.pendingRecord,
      saveError: clearedReview ? null : state.saveError,
      saveErrorCode: clearedReview ? null : state.saveErrorCode,
      rejectionNote: null,
      parsedResult: null,
      llmSuggestionMeta: null,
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
      demoScreening: null,
      validatedDraft: null,
      readback: { ...INITIAL_READBACK_STATE },
      confirmation: null,
      pendingRecord: null,
      saveError: null,
      saveErrorCode: null,
      rejectionNote: null,
      correctionTarget: withUpdatedCorrectionEdits(
        state.correctionTarget,
        state.formValues,
        targetTranscript
      ),
      parsedResult: null,
      llmSuggestionMeta: null,
      extractionConflicts: [],
      transcriptSubmitted: false,
      errors: {
        ...state.errors,
        rawTranscript: transcriptRes.error
      }
    };
  }

  const parsed = parseGrowthTranscript(targetTranscript, targetLanguage);
  return finalizeParsedReviewTransition(
    state,
    targetTranscript,
    targetInputMode,
    targetLanguage,
    parsed,
    null,
    clearedReview
  );
}

/**
 * Pure reducer managing M1–M6 entry, correction, read-back, explicit confirmation, and offline IndexedDB save states.
 * Saved records in 'saved_local' and stale-conflict error states stay strictly locked until cleared or reloaded.
 */
export function entryPipelineReducer(
  state: GrowthEntryWorkflowState,
  action: EntryPipelineAction
): GrowthEntryWorkflowState {
  switch (action.type) {
    case 'SET_LANGUAGE': {
      if (isLockedAgainstMutation(state)) {
        return state;
      }
      const clearedReview = isStagedOrConfirmedStatus(state.status);
      return {
        ...state,
        language: action.language,
        status: clearedReview ? 'needs_review' : state.status,
        priorReviewCleared: clearedReview || state.priorReviewCleared,
        demoScreening: clearedReview ? null : state.demoScreening,
        validatedDraft: clearedReview ? null : state.validatedDraft,
        readback: clearedReview ? { ...INITIAL_READBACK_STATE } : state.readback,
        confirmation: clearedReview ? null : state.confirmation,
        pendingRecord: clearedReview ? null : state.pendingRecord,
        saveError: clearedReview ? null : state.saveError,
        saveErrorCode: clearedReview ? null : state.saveErrorCode,
        rejectionNote: null
      };
    }

    case 'UPDATE_TRANSCRIPT': {
      if (isLockedAgainstMutation(state)) {
        return state;
      }
      const clearedReview = isStagedOrConfirmedStatus(state.status);
      return {
        ...state,
        rawTranscript: action.rawTranscript,
        inputMode: 'typed',
        transcriptSubmitted: false,
        status: clearedReview ? 'needs_review' : state.status,
        priorReviewCleared: clearedReview || state.priorReviewCleared,
        demoScreening: clearedReview ? null : state.demoScreening,
        validatedDraft: clearedReview ? null : state.validatedDraft,
        readback: clearedReview ? { ...INITIAL_READBACK_STATE } : state.readback,
        confirmation: clearedReview ? null : state.confirmation,
        pendingRecord: clearedReview ? null : state.pendingRecord,
        saveError: clearedReview ? null : state.saveError,
        saveErrorCode: clearedReview ? null : state.saveErrorCode,
        rejectionNote: null,
        correctionTarget: withUpdatedCorrectionEdits(
          state.correctionTarget,
          state.formValues,
          action.rawTranscript
        ),
        errors: omitErrorKey(state.errors, 'rawTranscript')
      };
    }

    case 'SUBMIT_TYPED_TRANSCRIPT': {
      if (isLockedAgainstMutation(state)) {
        return state;
      }
      const clearedReview = isStagedOrConfirmedStatus(state.status);
      const trimmed = state.rawTranscript.trim();

      if (trimmed.length === 0) {
        return {
          ...state,
          status: clearedReview ? 'needs_review' : state.status,
          priorReviewCleared: clearedReview || state.priorReviewCleared,
          demoScreening: clearedReview ? null : state.demoScreening,
          validatedDraft: clearedReview ? null : state.validatedDraft,
          readback: clearedReview ? { ...INITIAL_READBACK_STATE } : state.readback,
          confirmation: clearedReview ? null : state.confirmation,
          pendingRecord: clearedReview ? null : state.pendingRecord,
          saveError: clearedReview ? null : state.saveError,
          saveErrorCode: clearedReview ? null : state.saveErrorCode,
          rejectionNote: null,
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
          demoScreening: null,
          validatedDraft: null,
          readback: { ...INITIAL_READBACK_STATE },
          confirmation: null,
          pendingRecord: null,
          saveError: null,
          saveErrorCode: null,
          rejectionNote: null,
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
        demoScreening: null,
        validatedDraft: null,
        readback: { ...INITIAL_READBACK_STATE },
        confirmation: null,
        pendingRecord: null,
        saveError: null,
        saveErrorCode: null,
        rejectionNote: null,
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

    case 'APPLY_EXTERNAL_EXTRACTION': {
      if (isLockedAgainstMutation(state)) {
        return state;
      }
      if (
        state.draftId !== action.targetDraftId ||
        state.rawTranscript !== action.sourceTranscript
      ) {
        return state;
      }
      if (action.sourceTranscript.trim().length === 0) {
        return state;
      }
      const transcriptRes = validateRawTranscript(action.sourceTranscript);
      if (!transcriptRes.ok) {
        return state;
      }
      const clearedReview = isStagedOrConfirmedStatus(state.status);
      const llmParsed: ParsedGrowthFields = {
        ...action.parsed,
        parserSource: 'llm_optional'
      };
      return finalizeParsedReviewTransition(
        state,
        action.sourceTranscript,
        state.inputMode === 'typed' ? 'typed' : state.inputMode,
        state.language,
        llmParsed,
        { provider: action.provider, model: action.model },
        clearedReview
      );
    }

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
      if (isLockedAgainstMutation(state)) {
        return state;
      }
      const clearedReview = isStagedOrConfirmedStatus(state.status);
      const errorKey = mapFormFieldToErrorKey(action.field);
      const nextManualFields =
        errorKey === 'rawTranscript'
          ? state.manualFields
          : {
              ...state.manualFields,
              [errorKey]: action.value.trim().length > 0
            };
      const nextFormValues: GrowthFormValues = {
        ...state.formValues,
        [action.field]: action.value
      };

      return {
        ...state,
        status: 'needs_review',
        inputMode:
          state.rawTranscript.trim().length > 0 ? state.inputMode : 'typed',
        priorReviewCleared: clearedReview || state.priorReviewCleared,
        demoScreening: null,
        validatedDraft: null,
        readback: { ...INITIAL_READBACK_STATE },
        confirmation: null,
        pendingRecord: null,
        saveError: null,
        saveErrorCode: null,
        rejectionNote: null,
        manualFields: nextManualFields,
        formValues: nextFormValues,
        correctionTarget: withUpdatedCorrectionEdits(
          state.correctionTarget,
          nextFormValues,
          state.rawTranscript
        ),
        errors: omitErrorKey(state.errors, errorKey),
        missingFields: updateMissingFieldsOnEdit(state, action.field, action.value)
      };
    }

    case 'UPDATE_AGE_UNIT': {
      if (isLockedAgainstMutation(state)) {
        return state;
      }
      const clearedReview = isStagedOrConfirmedStatus(state.status);
      const nextFormValues: GrowthFormValues = {
        ...state.formValues,
        ageInputUnit: action.ageInputUnit
      };

      return {
        ...state,
        status: 'needs_review',
        inputMode:
          state.rawTranscript.trim().length > 0 ? state.inputMode : 'typed',
        priorReviewCleared: clearedReview || state.priorReviewCleared,
        demoScreening: null,
        validatedDraft: null,
        readback: { ...INITIAL_READBACK_STATE },
        confirmation: null,
        pendingRecord: null,
        saveError: null,
        saveErrorCode: null,
        rejectionNote: null,
        manualFields: {
          ...state.manualFields,
          ageMonths: state.formValues.ageInputValue.trim().length > 0
        },
        formValues: nextFormValues,
        correctionTarget: withUpdatedCorrectionEdits(
          state.correctionTarget,
          nextFormValues,
          state.rawTranscript
        ),
        errors: omitErrorKey(state.errors, 'ageMonths')
      };
    }

    case 'SET_DEMO_REVIEW_REQUESTED': {
      if (isLockedAgainstMutation(state)) {
        return state;
      }
      const clearedReview = isStagedOrConfirmedStatus(state.status);
      // Do NOT alter correctionTarget.hasFieldEdits here: changing the demo toggle alone
      // must never bypass M6's normalized growth-field/transcript change check.
      return {
        ...state,
        demoReviewRequested: action.demoReviewRequested,
        status: clearedReview ? 'needs_review' : state.status,
        priorReviewCleared: clearedReview || state.priorReviewCleared,
        demoScreening: clearedReview ? null : state.demoScreening,
        validatedDraft: clearedReview ? null : state.validatedDraft,
        readback: clearedReview ? { ...INITIAL_READBACK_STATE } : state.readback,
        confirmation: clearedReview ? null : state.confirmation,
        pendingRecord: clearedReview ? null : state.pendingRecord,
        saveError: clearedReview ? null : state.saveError,
        saveErrorCode: clearedReview ? null : state.saveErrorCode,
        rejectionNote: null
      };
    }

    case 'VALIDATE_AND_STAGE_REVIEW': {
      if (isLockedAgainstMutation(state)) {
        return state;
      }
      const summary = validateGrowthFormInput(state.formValues, state.rawTranscript);

      if (!summary.isValid || !summary.normalized) {
        return {
          ...state,
          status: 'needs_review',
          validationAttempted: true,
          errors: summary.errors,
          missingFields: summary.missingFields,
          demoScreening: null,
          validatedDraft: null,
          readback: { ...INITIAL_READBACK_STATE },
          confirmation: null,
          pendingRecord: null,
          saveError: null,
          saveErrorCode: null,
          rejectionNote: null
        };
      }

      if (
        state.correctionTarget &&
        !hasCorrectedContentChanges(
          {
            childName: summary.normalized.childName,
            ageInputValue: summary.normalized.ageInputValue,
            ageInputUnit: summary.normalized.ageInputUnit,
            weightKg: summary.normalized.weightKg,
            heightCm: summary.normalized.heightCm,
            rawTranscript: summary.normalized.rawTranscript
          },
          state.correctionTarget.originalRecord
        )
      ) {
        return {
          ...state,
          status: 'needs_review',
          validationAttempted: true,
          errors: {},
          missingFields: [],
          demoScreening: null,
          validatedDraft: null,
          readback: { ...INITIAL_READBACK_STATE },
          confirmation: null,
          pendingRecord: null,
          saveError: null,
          saveErrorCode: null,
          correctionTarget: {
            ...state.correctionTarget,
            hasFieldEdits: false
          },
          rejectionNote:
            'No normalized field or transcript changes were detected. Modify at least one field or the transcript before re-confirming this failed record.'
        };
      }

      const evaluatedScreening = evaluateDemoScreening({
        demoReviewRequested: state.demoReviewRequested
      });

      return {
        ...state,
        status: 'draft_validated_unconfirmed',
        validationAttempted: true,
        errors: {},
        missingFields: [],
        priorReviewCleared: false,
        demoScreening: evaluatedScreening,
        readback: { ...INITIAL_READBACK_STATE },
        confirmation: null,
        pendingRecord: null,
        saveError: null,
        saveErrorCode: null,
        rejectionNote: null,
        correctionTarget: state.correctionTarget
          ? { ...state.correctionTarget, hasFieldEdits: true }
          : null,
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

    case 'START_READBACK': {
      if (
        isLockedAgainstMutation(state) ||
        !state.validatedDraft ||
        state.validatedDraft.confirmed ||
        (state.status !== 'draft_validated_unconfirmed' &&
          state.status !== 'awaiting_confirmation' &&
          state.status !== 'speaking_readback')
      ) {
        return state;
      }

      return {
        ...state,
        status: 'speaking_readback',
        confirmation: null,
        pendingRecord: null,
        saveError: null,
        saveErrorCode: null,
        rejectionNote: null,
        readback: {
          text: action.readbackText,
          outcome: 'speaking',
          reason: null,
          voiceLangUsed: null
        }
      };
    }

    case 'COMPLETE_READBACK': {
      if (state.status !== 'speaking_readback' || !state.validatedDraft) {
        return state;
      }

      return {
        ...state,
        status: 'awaiting_confirmation',
        readback: {
          text: state.readback.text,
          outcome: action.outcome,
          reason: action.reason,
          voiceLangUsed: action.voiceLangUsed
        }
      };
    }

    case 'CONFIRM_DRAFT': {
      if (
        state.status !== 'awaiting_confirmation' ||
        !state.validatedDraft ||
        state.validatedDraft.confirmed
      ) {
        return state;
      }

      return {
        ...state,
        status: 'confirmed_unsaved',
        rejectionNote: null,
        saveError: null,
        saveErrorCode: null,
        pendingRecord: null,
        validatedDraft: {
          ...state.validatedDraft,
          confirmed: true,
          saved: false
        },
        confirmation: {
          confirmationMethod: action.method,
          confirmationKeyword: action.keyword,
          confirmedAt: action.confirmedAt
        }
      };
    }

    case 'REJECT_CONFIRMATION': {
      if (
        state.status !== 'speaking_readback' &&
        state.status !== 'awaiting_confirmation' &&
        state.status !== 'draft_validated_unconfirmed'
      ) {
        return state;
      }

      const cleanKeyword = action.keyword?.trim();
      const rejectionNote = cleanKeyword
        ? `Declined confirmation ("${cleanKeyword}"). Review or edit the fields above and tap Review & Read Back when ready.`
        : 'Confirmation declined. Review or edit the fields above and tap Review & Read Back when ready.';

      return {
        ...state,
        status: 'needs_review',
        priorReviewCleared: false,
        demoScreening: null,
        validatedDraft: null,
        confirmation: null,
        pendingRecord: null,
        saveError: null,
        saveErrorCode: null,
        readback: {
          text: null,
          outcome: 'cancelled',
          reason: null,
          voiceLangUsed: null
        },
        rejectionNote
      };
    }

    case 'START_SAVE': {
      if (
        state.status !== 'confirmed_unsaved' ||
        !state.validatedDraft ||
        !state.validatedDraft.confirmed ||
        state.validatedDraft.saved !== false ||
        !state.confirmation
      ) {
        return state;
      }

      const activeScreening =
        state.demoScreening ??
        evaluateDemoScreening({ demoReviewRequested: state.demoReviewRequested });

      const buildRes = state.correctionTarget
        ? buildCorrectedGrowthRecord(
            state.validatedDraft,
            state.confirmation,
            state.correctionTarget,
            activeScreening
          )
        : buildGrowthRecord(state.validatedDraft, state.confirmation, activeScreening);
      if (!buildRes.ok) {
        return {
          ...state,
          status: 'save_error',
          pendingRecord: null,
          saveError: buildRes.error,
          saveErrorCode: 'STORAGE_ERROR'
        };
      }

      return {
        ...state,
        status: 'saving',
        pendingRecord: buildRes.value,
        saveError: null,
        saveErrorCode: null
      };
    }

    case 'SAVE_SUCCEEDED': {
      if (state.status !== 'saving') {
        return state;
      }

      return {
        ...createInitialWorkflowState(action.nextDraftId, state.language),
        status: 'saved_local',
        lastSavedRecord: action.savedRecord
      };
    }

    case 'SAVE_FAILED': {
      if (state.status !== 'saving') {
        return state;
      }

      return {
        ...state,
        status: 'save_error',
        saveError: action.error,
        saveErrorCode: action.conflictType ?? 'STORAGE_ERROR'
      };
    }

    case 'RETRY_SAVE': {
      if (
        state.status !== 'save_error' ||
        state.saveErrorCode === 'STALE_CORRECTION' ||
        !state.validatedDraft ||
        !state.validatedDraft.confirmed ||
        !state.confirmation ||
        !state.pendingRecord
      ) {
        return state;
      }

      const check = state.correctionTarget
        ? validateCorrectedRecordCandidate(
            state.pendingRecord,
            state.correctionTarget.originalRecord
          )
        : validatePrePersistRecord(state.pendingRecord);
      if (!check.ok) {
        return {
          ...state,
          status: 'save_error',
          saveError: check.error,
          saveErrorCode: 'STORAGE_ERROR'
        };
      }

      return {
        ...state,
        status: 'saving',
        saveError: null,
        saveErrorCode: null
      };
    }

    case 'EDIT_SAVE_ERROR_DRAFT': {
      if (
        state.status !== 'save_error' ||
        state.saveErrorCode === 'STALE_CORRECTION'
      ) {
        return state;
      }

      return {
        ...state,
        status: 'needs_review',
        priorReviewCleared: true,
        demoScreening: null,
        validatedDraft: null,
        confirmation: null,
        pendingRecord: null,
        saveError: null,
        saveErrorCode: null,
        readback: { ...INITIAL_READBACK_STATE },
        rejectionNote: null
      };
    }

    case 'START_CORRECTION': {
      if (state.status === 'saving') {
        return state;
      }
      const rec = action.record;
      if (rec.syncStatus !== 'sync_failed' || rec.syncRetryable !== false) {
        return state;
      }

      const origUpdatedMs = parseStrictUtcMs(rec.updatedAt) ?? Date.now();
      const serverUpdatedMs = extractServerUpdatedAtFromError(rec.lastSyncError);
      const minNextUpdatedAtMs =
        serverUpdatedMs !== null
          ? Math.max(origUpdatedMs, serverUpdatedMs) + 1
          : origUpdatedMs + 1;

      const nextForm: GrowthFormValues = {
        childName: rec.childName,
        ageInputValue: String(rec.ageInputValue),
        ageInputUnit: rec.ageInputUnit,
        weightKg: String(rec.weightKg),
        heightCm: String(rec.heightCm)
      };

      return {
        ...createInitialWorkflowState(rec.id, rec.language),
        status: 'needs_review',
        inputMode: rec.inputMode,
        rawTranscript: rec.rawTranscript,
        demoReviewRequested: rec.screeningFlag === 'demo_review',
        formValues: nextForm,
        manualFields: {
          childName: true,
          ageMonths: true,
          weightKg: true,
          heightCm: true
        },
        transcriptSubmitted: rec.rawTranscript.trim().length > 0,
        correctionTarget: {
          recordId: rec.id,
          originalRecord: rec,
          originalUpdatedAt: rec.updatedAt,
          minNextUpdatedAtMs,
          hasFieldEdits: false
        }
      };
    }

    case 'CANCEL_CORRECTION':
      if (state.status === 'saving') {
        return state;
      }
      return createInitialWorkflowState(action.draftId, state.language);

    case 'CLEAR_DRAFT':
      if (state.status === 'saving') {
        return state;
      }
      return createInitialWorkflowState(action.draftId, state.language);

    default: {
      const exhaustiveCheck: never = action;
      return exhaustiveCheck;
    }
  }
}
