import type { GrowthEntryWorkflowState, GrowthFieldKey } from '../types/growth';

interface DraftReviewCardProps {
  state: GrowthEntryWorkflowState;
}

const LANGUAGE_LABELS: Record<GrowthEntryWorkflowState['language'], string> = {
  en: 'English (en)',
  te: 'Telugu (te)',
  hi: 'Hindi (hi)'
};

const MISSING_FIELD_LABELS: Record<GrowthFieldKey, string> = {
  childName: 'Child Name',
  ageMonths: 'Age',
  weightKg: 'Weight (kg)',
  heightCm: 'Height (cm)'
};

export function DraftReviewCard({ state }: DraftReviewCardProps) {
  const { status, validatedDraft, parsedResult } = state;

  const statusBadgeText =
    status === 'draft_validated_unconfirmed'
      ? 'Draft Validated — Unconfirmed & Unsaved'
      : status === 'needs_review'
        ? 'Needs Review — Editing Draft'
        : 'Idle — Empty Draft';

  const statusBadgeClass =
    status === 'draft_validated_unconfirmed'
      ? 'review-badge-staged'
      : status === 'needs_review'
        ? 'review-badge-editing'
        : 'review-badge-idle';

  return (
    <section className="card-panel" aria-labelledby="draft-review-heading">
      <div className="panel-header">
        <h2 id="draft-review-heading">3. Review State (Unconfirmed &amp; Unsaved)</h2>
        <span className={`review-badge ${statusBadgeClass}`} role="status" aria-live="polite">
          {statusBadgeText}
        </span>
      </div>

      <div className="separation-banner" role="note" aria-label="Draft Storage Boundary">
        <strong>ENTERED DRAFT ONLY — NOT CONFIRMED OR SAVED</strong>
        <span>
          Entries stay in memory only. Spoken confirmation arrives in M4, and offline Dexie
          storage arrives in M5. Refreshing the page clears this draft.
        </span>
      </div>

      <dl className="review-grid">
        <div className="review-item">
          <dt>Draft UUID</dt>
          <dd className="mono-text">{state.draftId}</dd>
        </div>

        <div className="review-item">
          <dt>Input Mode &amp; Language</dt>
          <dd>
            {state.inputMode} &middot; {LANGUAGE_LABELS[state.language]}
          </dd>
        </div>

        <div className="review-item">
          <dt>Confirmation Status</dt>
          <dd className="status-warn">Not confirmed (M4)</dd>
        </div>

        <div className="review-item">
          <dt>Persistence Status</dt>
          <dd className="status-warn">Not saved locally (M5)</dd>
        </div>
      </dl>

      {parsedResult && (
        <div className="parser-diagnostics-box">
          <h3>Parser Diagnostics (Local Rule-Based Only)</h3>
          <dl className="review-grid">
            <div className="review-item">
              <dt>Parser Source</dt>
              <dd>{parsedResult.parserSource}</dd>
            </div>
            <div className="review-item">
              <dt>Detected Language &amp; Confidence</dt>
              <dd
                className={
                  parsedResult.confidence === 'high'
                    ? 'status-ok'
                    : parsedResult.confidence === 'partial'
                      ? 'status-warn'
                      : 'status-err'
                }
              >
                {parsedResult.detectedLanguage} &middot; {parsedResult.confidence}
              </dd>
            </div>
            {parsedResult.unassignedNumbers.length > 0 && (
              <div className="review-item review-item-wide">
                <dt>Unassigned Numbers (Never Auto-Assigned)</dt>
                <dd className="status-err">{parsedResult.unassignedNumbers.join(', ')}</dd>
              </div>
            )}
          </dl>
          {parsedResult.warnings.length > 0 && (
            <div className="warning-banner" role="status">
              <strong>Parser Warnings / Review Notes:</strong>
              <ul className="compact-list">
                {parsedResult.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {validatedDraft ? (
        <div className="staged-draft-box">
          <h3>Staged Draft Values (Ready for M4 Read-Back Later)</h3>
          <dl className="review-grid">
            <div className="review-item">
              <dt>Child Name</dt>
              <dd>{validatedDraft.childName}</dd>
            </div>

            <div className="review-item">
              <dt>Canonical Age</dt>
              <dd>
                {validatedDraft.ageMonths} months ({validatedDraft.ageInputValue}{' '}
                {validatedDraft.ageInputUnit})
              </dd>
            </div>

            <div className="review-item">
              <dt>Weight</dt>
              <dd>{validatedDraft.weightKg} kg</dd>
            </div>

            <div className="review-item">
              <dt>Height</dt>
              <dd>{validatedDraft.heightCm} cm</dd>
            </div>

            <div className="review-item review-item-wide">
              <dt>Typed Transcript</dt>
              <dd>{validatedDraft.rawTranscript || 'None (entered directly via form)'}</dd>
            </div>

            <div className="review-item review-item-wide">
              <dt>Demo Marker</dt>
              <dd>isDemoData: {String(validatedDraft.isDemoData)}</dd>
            </div>
          </dl>
        </div>
      ) : (
        <div className="pending-review-box">
          {state.rawTranscript.trim().length > 0 && (
            <p className="transcript-preview">
              <strong>Current Typed Note:</strong> &ldquo;{state.rawTranscript.trim()}&rdquo;
            </p>
          )}
          {state.missingFields.length > 0 ? (
            <p className="pending-summary">
              Missing required fields:{' '}
              {state.missingFields.map((key) => MISSING_FIELD_LABELS[key]).join(', ')}.
            </p>
          ) : (
            <p className="pending-summary">
              Review all 4 fields above and click <strong>Review Entered Draft</strong> to validate
              and inspect the canonical unconfirmed draft.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
