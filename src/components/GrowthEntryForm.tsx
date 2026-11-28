import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { EditableTextField } from '../state/entryPipeline';
import type {
  AgeUnit,
  EntryPipelineStatus,
  FieldValidationErrors,
  GrowthFormValues
} from '../types/growth';
import { validateAgeInput } from '../utils/growthValidation';

interface GrowthEntryFormProps {
  formValues: GrowthFormValues;
  errors: FieldValidationErrors;
  status: EntryPipelineStatus;
  priorReviewCleared: boolean;
  extractionConflicts: string[];
  onFieldChange: (field: EditableTextField, value: string) => void;
  onAgeUnitChange: (unit: AgeUnit) => void;
  onSubmitReview: () => void;
  onClearDraft: () => void;
}

const FIELD_LABEL_LIST: Array<{ key: keyof FieldValidationErrors; label: string }> = [
  { key: 'childName', label: 'Child Name' },
  { key: 'ageMonths', label: 'Age' },
  { key: 'weightKg', label: 'Weight (kg)' },
  { key: 'heightCm', label: 'Height (cm)' },
  { key: 'rawTranscript', label: 'Typed Transcript' }
];

export function GrowthEntryForm({
  formValues,
  errors,
  status,
  priorReviewCleared,
  extractionConflicts,
  onFieldChange,
  onAgeUnitChange,
  onSubmitReview,
  onClearDraft
}: GrowthEntryFormProps) {
  const [submitAttempts, setSubmitAttempts] = useState(0);
  const errorSummaryRef = useRef<HTMLDivElement | null>(null);

  const activeErrorEntries = FIELD_LABEL_LIST.filter(({ key }) => Boolean(errors[key])).map(
    ({ key, label }) => ({
      key,
      label,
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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmitReview();
    setSubmitAttempts((count) => count + 1);
  };

  return (
    <section className="card-panel" aria-labelledby="structured-form-heading">
      <div className="panel-header">
        <h2 id="structured-form-heading">2. Child Growth Entry Form</h2>
        <span className="draft-pill">Draft Only</span>
      </div>

      {priorReviewCleared && status === 'needs_review' && (
        <p className="warning-banner" role="status" aria-live="polite">
          Draft edited — previous staged review status was cleared. Review fields again before
          staging.
        </p>
      )}

      {extractionConflicts.length > 0 && (
        <div className="warning-banner" role="status" aria-live="polite">
          <strong>Manual field conflicts preserved for review:</strong>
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
            Please fix {activeErrorEntries.length} validation issue
            {activeErrorEntries.length === 1 ? '' : 's'} before reviewing this draft:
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
            Child Name (Synthetic Demo Only) <span aria-hidden="true">*</span>
          </label>
          <input
            id="child-name-input"
            name="childName"
            type="text"
            autoComplete="off"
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
            1–80 characters. Never enter real children&apos;s names or PII.
          </p>
          {errors.childName && (
            <p id="child-name-error" className="field-error" role="alert">
              {errors.childName}
            </p>
          )}
        </div>

        <fieldset className="field-fieldset">
          <legend>
            Child Age <span aria-hidden="true">*</span>
          </legend>
          <div className="segmented-row" role="group" aria-label="Age unit">
            <button
              type="button"
              className={`toggle-pill ${
                formValues.ageInputUnit === 'months' ? 'toggle-pill-active' : ''
              }`}
              aria-pressed={formValues.ageInputUnit === 'months'}
              onClick={() => onAgeUnitChange('months')}
            >
              Months
            </button>
            <button
              type="button"
              className={`toggle-pill ${
                formValues.ageInputUnit === 'years' ? 'toggle-pill-active' : ''
              }`}
              aria-pressed={formValues.ageInputUnit === 'years'}
              onClick={() => onAgeUnitChange('years')}
            >
              Years
            </button>
          </div>

          <div className="field-group">
            <label htmlFor="age-value-input">
              Age Value ({formValues.ageInputUnit === 'months' ? 'Months' : 'Years'})
            </label>
            <div className="input-with-unit">
              <input
                id="age-value-input"
                name="ageInputValue"
                type="text"
                inputMode="decimal"
                autoComplete="off"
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
                ? `Canonical age: ${liveAgeCheck.value.ageMonths} months`
                : formValues.ageInputUnit === 'months'
                  ? 'Allowed range: greater than 0 up to 240 months.'
                  : 'Allowed range: greater than 0 up to 20 years (converted to 1–240 months).'}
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
            Weight (kg) <span aria-hidden="true">*</span>
          </label>
          <div className="input-with-unit">
            <input
              id="weight-kg-input"
              name="weightKg"
              type="text"
              inputMode="decimal"
              autoComplete="off"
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
            Positive number up to 100 kg.
          </p>
          {errors.weightKg && (
            <p id="weight-error" className="field-error" role="alert">
              {errors.weightKg}
            </p>
          )}
        </div>

        <div className="field-group">
          <label htmlFor="height-cm-input">
            Height (cm) <span aria-hidden="true">*</span>
          </label>
          <div className="input-with-unit">
            <input
              id="height-cm-input"
              name="heightCm"
              type="text"
              inputMode="decimal"
              autoComplete="off"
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
            Positive number up to 220 cm.
          </p>
          {errors.heightCm && (
            <p id="height-error" className="field-error" role="alert">
              {errors.heightCm}
            </p>
          )}
        </div>

        <div className="form-actions">
          <button type="submit" className="btn-primary">
            Review Entered Draft
          </button>
          <button type="button" className="btn-secondary" onClick={onClearDraft}>
            Clear Draft
          </button>
        </div>
      </form>
    </section>
  );
}
