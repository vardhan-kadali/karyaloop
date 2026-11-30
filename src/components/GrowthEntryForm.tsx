import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { AppUiTranslations } from '../i18n/translations';
import type { EditableTextField } from '../state/entryPipeline';
import type {
  AgeUnit,
  CorrectionTargetMetadata,
  EntryPipelineStatus,
  FieldValidationErrors,
  GrowthFormValues,
  SaveFailureCode
} from '../types/growth';
import { validateAgeInput } from '../utils/growthValidation';

interface GrowthEntryFormProps {
  formValues: GrowthFormValues;
  errors: FieldValidationErrors;
  status: EntryPipelineStatus;
  saveErrorCode: SaveFailureCode | null;
  correctionTarget: CorrectionTargetMetadata | null;
  demoReviewRequested: boolean;
  priorReviewCleared: boolean;
  rejectionNote: string | null;
  extractionConflicts: string[];
  t: AppUiTranslations['form'];
  onFieldChange: (field: EditableTextField, value: string) => void;
  onAgeUnitChange: (unit: AgeUnit) => void;
  onDemoReviewToggle: (requested: boolean) => void;
  onSubmitReview: () => void;
  onClearDraft: () => void;
  onCancelCorrection: () => void;
}

const VALIDATION_KEY_ORDER: Array<keyof FieldValidationErrors> = [
  'childName',
  'ageMonths',
  'weightKg',
  'heightCm',
  'rawTranscript'
];

export function GrowthEntryForm({
  formValues,
  errors,
  status,
  saveErrorCode,
  correctionTarget,
  demoReviewRequested,
  priorReviewCleared,
  rejectionNote,
  extractionConflicts,
  t,
  onFieldChange,
  onAgeUnitChange,
  onDemoReviewToggle,
  onSubmitReview,
  onClearDraft,
  onCancelCorrection
}: GrowthEntryFormProps) {
  const [submitAttempts, setSubmitAttempts] = useState(0);
  const errorSummaryRef = useRef<HTMLDivElement | null>(null);

  const activeErrorEntries = VALIDATION_KEY_ORDER.filter((key) => Boolean(errors[key])).map(
    (key) => ({
      key,
      label: t.validationLabels[key],
      message: errors[key] as string
    })
  );

  useEffect(() => {
    if (submitAttempts > 0 && activeErrorEntries.length > 0) {
      errorSummaryRef.current?.focus();
    }
  }, [submitAttempts, activeErrorEntries.length]);

  const liveAgeCheck =
    formValues.ageInputValue.trim().length > 0
      ? validateAgeInput(formValues.ageInputValue, formValues.ageInputUnit)
      : null;

  const isSaving = status === 'saving';
  const isStaleConflictLocked =
    status === 'save_error' && saveErrorCode === 'STALE_CORRECTION';
  const isReadOnlyLocked =
    status === 'saving' || status === 'saved_local' || isStaleConflictLocked;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isReadOnlyLocked) {
      return;
    }
    onSubmitReview();
    setSubmitAttempts((count) => count + 1);
  };

  return (
    <section className="card-panel" aria-labelledby="structured-form-heading">
      <div className="panel-header">
        <h2 id="structured-form-heading">{t.heading}</h2>
        <span className="draft-pill">
          {isStaleConflictLocked
            ? t.staleSnapshotPill
            : correctionTarget
              ? t.correctionModePill
              : status === 'saved_local'
                ? t.readOnlyPill
                : t.draftOnlyPill}
        </span>
      </div>

      {correctionTarget && (
        <div className="correction-banner" role="status" aria-live="polite">
          <div className="correction-banner-header">
            <strong>
              {t.correctingPrefix} (<span className="mono-text">{correctionTarget.recordId}</span>)
            </strong>
            <button
              type="button"
              className="btn-secondary"
              disabled={isSaving}
              onClick={onCancelCorrection}
            >
              {t.cancelCorrectionBtn}
            </button>
          </div>
          <p className="banner-subtext">
            <code>createdAt</code>:{' '}
            <span className="mono-text">{correctionTarget.originalRecord.createdAt}</span>
          </p>
        </div>
      )}

      {status === 'saved_local' && (
        <p className="info-banner" role="status" aria-live="polite">
          {t.savedReadOnlyNote}
        </p>
      )}

      {rejectionNote && status === 'needs_review' && (
        <p className="warning-banner" role="status" aria-live="polite">
          {rejectionNote}
        </p>
      )}

      {priorReviewCleared && status === 'needs_review' && (
        <p className="warning-banner" role="status" aria-live="polite">
          {t.priorReviewClearedNote}
        </p>
      )}

      {extractionConflicts.length > 0 && (
        <div className="warning-banner" role="status" aria-live="polite">
          <strong>{t.conflictsTitle}</strong>
          <ul className="compact-list">
            {extractionConflicts.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      {activeErrorEntries.length > 0 && (
        <div
          ref={errorSummaryRef}
          tabIndex={-1}
          className="error-summary"
          role="alert"
          aria-labelledby="form-error-summary-title"
        >
          <strong id="form-error-summary-title">
            {t.errorSummaryPrefix} {activeErrorEntries.length} {t.errorSummarySuffix}
          </strong>
          <ul>
            {activeErrorEntries.map((entry) => (
              <li key={entry.key}>
                <strong>{entry.label}:</strong> {entry.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <form noValidate onSubmit={handleSubmit} className="growth-form">
        <div className="field-group">
          <label htmlFor="child-name-input">
            {t.childNameLabel} <span aria-hidden="true">*</span>
          </label>
          <input
            id="child-name-input"
            name="childName"
            type="text"
            autoComplete="off"
            disabled={isReadOnlyLocked}
            className={`text-input ${errors.childName ? 'input-invalid' : ''}`}
            value={formValues.childName}
            onChange={(event) => onFieldChange('childName', event.target.value)}
            placeholder="e.g. Demo Ananya"
            aria-required="true"
            aria-invalid={Boolean(errors.childName)}
            aria-describedby={
              errors.childName ? 'child-name-hint child-name-error' : 'child-name-hint'
            }
          />
          <p id="child-name-hint" className="field-hint">
            {t.childNameHint}
          </p>
          {errors.childName && (
            <p id="child-name-error" className="field-error" role="alert">
              {errors.childName}
            </p>
          )}
        </div>

        <fieldset className="field-fieldset">
          <legend>
            {t.ageLegend} <span aria-hidden="true">*</span>
          </legend>
          <div className="segmented-row" role="group" aria-label={t.ageUnitAria}>
            <button
              type="button"
              className={`toggle-pill ${
                formValues.ageInputUnit === 'months' ? 'toggle-pill-active' : ''
              }`}
              disabled={isReadOnlyLocked}
              aria-pressed={formValues.ageInputUnit === 'months'}
              onClick={() => onAgeUnitChange('months')}
            >
              {t.months}
            </button>
            <button
              type="button"
              className={`toggle-pill ${
                formValues.ageInputUnit === 'years' ? 'toggle-pill-active' : ''
              }`}
              disabled={isReadOnlyLocked}
              aria-pressed={formValues.ageInputUnit === 'years'}
              onClick={() => onAgeUnitChange('years')}
            >
              {t.years}
            </button>
          </div>

          <div className="field-group">
            <label htmlFor="age-value-input">
              {t.ageValueLabel} ({formValues.ageInputUnit === 'months' ? t.months : t.years})
            </label>
            <div className="input-with-unit">
              <input
                id="age-value-input"
                name="ageInputValue"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                disabled={isReadOnlyLocked}
                className={`text-input ${errors.ageMonths ? 'input-invalid' : ''}`}
                value={formValues.ageInputValue}
                onChange={(event) => onFieldChange('ageInputValue', event.target.value)}
                placeholder={formValues.ageInputUnit === 'months' ? 'e.g. 18' : 'e.g. 2.5'}
                aria-required="true"
                aria-invalid={Boolean(errors.ageMonths)}
                aria-describedby={
                  errors.ageMonths ? 'age-conversion-hint age-error' : 'age-conversion-hint'
                }
              />
              <span className="unit-tag" aria-hidden="true">
                {formValues.ageInputUnit}
              </span>
            </div>
            <p id="age-conversion-hint" className="field-hint">
              {liveAgeCheck?.ok
                ? `${t.canonicalAgePrefix}: ${liveAgeCheck.value.ageMonths} ${t.months}`
                : formValues.ageInputUnit === 'months'
                  ? t.monthsHint
                  : t.yearsHint}
            </p>
            {errors.ageMonths && (
              <p id="age-error" className="field-error" role="alert">
                {errors.ageMonths}
              </p>
            )}
          </div>
        </fieldset>

        <div className="field-group">
          <label htmlFor="weight-kg-input">
            {t.weightLabel} <span aria-hidden="true">*</span>
          </label>
          <div className="input-with-unit">
            <input
              id="weight-kg-input"
              name="weightKg"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={isReadOnlyLocked}
              className={`text-input ${errors.weightKg ? 'input-invalid' : ''}`}
              value={formValues.weightKg}
              onChange={(event) => onFieldChange('weightKg', event.target.value)}
              placeholder="e.g. 11.4"
              aria-required="true"
              aria-invalid={Boolean(errors.weightKg)}
              aria-describedby={errors.weightKg ? 'weight-hint weight-error' : 'weight-hint'}
            />
            <span className="unit-tag" aria-hidden="true">
              kg
            </span>
          </div>
          <p id="weight-hint" className="field-hint">
            {t.weightHint}
          </p>
          {errors.weightKg && (
            <p id="weight-error" className="field-error" role="alert">
              {errors.weightKg}
            </p>
          )}
        </div>

        <div className="field-group">
          <label htmlFor="height-cm-input">
            {t.heightLabel} <span aria-hidden="true">*</span>
          </label>
          <div className="input-with-unit">
            <input
              id="height-cm-input"
              name="heightCm"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={isReadOnlyLocked}
              className={`text-input ${errors.heightCm ? 'input-invalid' : ''}`}
              value={formValues.heightCm}
              onChange={(event) => onFieldChange('heightCm', event.target.value)}
              placeholder="e.g. 84.5"
              aria-required="true"
              aria-invalid={Boolean(errors.heightCm)}
              aria-describedby={errors.heightCm ? 'height-hint height-error' : 'height-hint'}
            />
            <span className="unit-tag" aria-hidden="true">
              cm
            </span>
          </div>
          <p id="height-hint" className="field-hint">
            {t.heightHint}
          </p>
          {errors.heightCm && (
            <p id="height-error" className="field-error" role="alert">
              {errors.heightCm}
            </p>
          )}
        </div>

        <div className="demo-toggle-box">
          <label className="demo-toggle-row" htmlFor="demo-review-toggle">
            <input
              id="demo-review-toggle"
              name="demoReviewRequested"
              type="checkbox"
              className="demo-toggle-checkbox"
              checked={demoReviewRequested}
              disabled={isReadOnlyLocked}
              onChange={(event) => onDemoReviewToggle(event.target.checked)}
              aria-describedby="demo-review-toggle-hint"
            />
            <span>
              <strong>{t.demoToggleTitle}</strong> {t.demoToggleTag}
            </span>
          </label>
          <p id="demo-review-toggle-hint" className="field-hint">
            {t.demoToggleHint}
          </p>
        </div>

        <div className="form-actions">
          <button type="submit" className="btn-primary" disabled={isReadOnlyLocked}>
            {isSaving ? t.savingLocallyBtn : t.submitReviewBtn}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={isSaving}
            onClick={correctionTarget ? onCancelCorrection : onClearDraft}
          >
            {status === 'saved_local'
              ? t.startNewDraftBtn
              : correctionTarget
                ? t.cancelCorrectionBtn
                : t.clearDraftBtn}
          </button>
        </div>
      </form>
    </section>
  );
}
