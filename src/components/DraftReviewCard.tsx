import type { AppUiTranslations } from '../i18n/translations';
import {
  DEMO_SCREENING_DISCLAIMER_SUBTEXT,
  DEMO_SCREENING_DISCLAIMER_TITLE,
  describePersistedScreening
} from '../screening/demoScreening';
import type { ConfirmationMethod, GrowthEntryWorkflowState } from '../types/growth';
import { DraftConfirmationPanel } from './DraftConfirmationPanel';

interface DraftReviewCardProps {
  state: GrowthEntryWorkflowState;
  t: AppUiTranslations['review'];
  confirmT: AppUiTranslations['confirm'];
  formT: AppUiTranslations['form'];
  onReplayReadback: () => void;
  onSkipReadback: () => void;
  onConfirm: (method: ConfirmationMethod, keyword: string | null) => void;
  onReject: (keyword: string | null) => void;
  onRetrySave: () => void;
  onEditFromSaveError: () => void;
  onReloadCorrection: () => void;
  onCancelCorrection: () => void;
  onClearDraft: () => void;
}

const LANGUAGE_LABELS: Record<GrowthEntryWorkflowState['language'], string> = {
  en: 'English (en)',
  te: 'Telugu (te)',
  hi: 'Hindi (hi)'
};

export function DraftReviewCard({
  state,
  t,
  confirmT,
  formT,
  onReplayReadback,
  onSkipReadback,
  onConfirm,
  onReject,
  onRetrySave,
  onEditFromSaveError,
  onReloadCorrection,
  onCancelCorrection,
  onClearDraft
}: DraftReviewCardProps) {
  const {
    status,
    validatedDraft,
    lastSavedRecord,
    parsedResult,
    llmSuggestionMeta,
    confirmation
  } = state;

  const statusBadgeText =
    status === 'saved_local'
      ? t.savedLocalBadge
      : status === 'save_error'
        ? t.saveErrorBadge
        : status === 'saving'
          ? t.savingBadge
          : status === 'confirmed_unsaved'
            ? t.confirmedUnsavedBadge
            : status === 'awaiting_confirmation'
              ? t.awaitingConfirmBadge
              : status === 'speaking_readback'
                ? t.speakingReadbackBadge
                : status === 'draft_validated_unconfirmed'
                  ? t.validatedUnconfirmedBadge
                  : status === 'needs_review'
                    ? t.needsReviewBadge
                    : t.idleBadge;

  const statusBadgeClass =
    status === 'saved_local' || status === 'confirmed_unsaved'
      ? 'review-badge-confirmed-unsaved'
      : status === 'save_error'
        ? 'review-badge-error'
        : status === 'awaiting_confirmation' ||
            status === 'speaking_readback' ||
            status === 'draft_validated_unconfirmed' ||
            status === 'saving'
          ? 'review-badge-staged'
          : status === 'needs_review'
            ? 'review-badge-editing'
            : 'review-badge-idle';

  const activeSummaryRecord =
    status === 'saved_local' && lastSavedRecord ? lastSavedRecord : validatedDraft;

  const screeningDisplay =
    status === 'saved_local' && lastSavedRecord
      ? describePersistedScreening(
          lastSavedRecord.screeningFlag,
          lastSavedRecord.screeningLabel
        )
      : state.demoScreening
        ? {
            badgeLabel: state.demoScreening.isAlert ? 'DEMO ALERT' : 'DEMO CLEAR',
            pillClass: state.demoScreening.isAlert
              ? 'screening-pill-demo_review'
              : 'screening-pill-demo_ok',
            isAlert: state.demoScreening.isAlert,
            isUnscreenedLegacy: false,
            displayLabel: state.demoScreening.screeningLabel,
            disclaimerTitle: state.demoScreening.disclaimerTitle,
            disclaimerText: state.demoScreening.disclaimerText,
            triggerReason: state.demoScreening.triggerReason
          }
        : null;

  const confirmationStatusLabel =
    status === 'saved_local' && lastSavedRecord
      ? lastSavedRecord.confirmationMethod === 'voice'
        ? `voice ("${lastSavedRecord.confirmationKeyword ?? ''}")`
        : 'Yes button tap'
      : (status === 'save_error' || status === 'saving' || status === 'confirmed_unsaved') &&
          confirmation
        ? confirmation.confirmationMethod === 'voice'
          ? `voice ("${confirmation.confirmationKeyword ?? ''}")`
          : 'Yes button tap'
        : status === 'awaiting_confirmation'
          ? t.awaitingConfirmBadge
          : status === 'speaking_readback'
            ? t.speakingReadbackBadge
            : '—';

  const persistenceStatusLabel =
    status === 'saved_local' && lastSavedRecord
      ? `KaryaLoopDB (${lastSavedRecord.syncStatus})`
      : status === 'saving'
        ? t.savingBadge
        : status === 'save_error'
          ? t.saveErrorBadge
          : status === 'confirmed_unsaved'
            ? t.confirmedUnsavedBadge
            : t.notSavedLocally;

  const isAiParsed = parsedResult?.parserSource === 'llm_optional';

  return (
    <section className="card-panel" aria-labelledby="draft-review-heading">
      <div className="panel-header">
        <h2 id="draft-review-heading">{t.heading}</h2>
        <span className={`review-badge ${statusBadgeClass}`} role="status" aria-live="polite">
          {statusBadgeText}
        </span>
      </div>

      <div className="separation-banner" role="note" aria-label={t.heading}>
        <strong>
          {status === 'saved_local'
            ? t.separationSaved
            : status === 'save_error'
              ? state.saveErrorCode === 'STALE_CORRECTION'
                ? t.separationStale
                : t.separationSaveFailed
              : status === 'confirmed_unsaved'
                ? t.separationConfirmedUnsaved
                : t.separationDefault}
        </strong>
        <span>{t.separationFootnote}</span>
      </div>

      {state.correctionTarget && (
        <div className="correction-banner" role="status">
          <strong>
            {formT.correctingPrefix}:{' '}
            <span className="mono-text">{state.correctionTarget.recordId}</span>
          </strong>
          <p className="banner-subtext">
            <code>createdAt</code>:{' '}
            <span className="mono-text">{state.correctionTarget.originalRecord.createdAt}</span>{' '}
            &middot; <code>updatedAt</code> &gt;{' '}
            <span className="mono-text">{state.correctionTarget.originalUpdatedAt}</span>
          </p>
        </div>
      )}

      <dl className="review-grid">
        <div className="review-item">
          <dt>
            {status === 'saved_local'
              ? t.nextDraftUuid
              : state.correctionTarget
                ? t.correctionUuid
                : t.draftUuid}
          </dt>
          <dd className="mono-text">{state.draftId}</dd>
        </div>

        <div className="review-item">
          <dt>{t.inputModeLang}</dt>
          <dd>
            {(activeSummaryRecord ?? state).inputMode} &middot;{' '}
            {LANGUAGE_LABELS[(activeSummaryRecord ?? state).language]}
          </dd>
        </div>

        <div className="review-item">
          <dt>{t.confirmStatusLabel}</dt>
          <dd
            className={
              status === 'saved_local' ||
              status === 'confirmed_unsaved' ||
              status === 'saving'
                ? 'status-ok'
                : 'status-warn'
            }
          >
            {confirmationStatusLabel}
          </dd>
        </div>

        <div className="review-item">
          <dt>{t.persistenceStatusLabel}</dt>
          <dd
            className={
              status === 'saved_local'
                ? 'status-ok'
                : status === 'save_error'
                  ? 'status-err'
                  : 'status-warn'
            }
          >
            {persistenceStatusLabel}
          </dd>
        </div>
      </dl>

      {parsedResult && (
        <div className="parser-diagnostics-box">
          <h3>{isAiParsed ? t.diagnosticsHeadingAi : t.diagnosticsHeadingOffline}</h3>
          <dl className="review-grid">
            <div className="review-item">
              <dt>{t.parserSourceLabel}</dt>
              <dd>
                {isAiParsed
                  ? llmSuggestionMeta
                    ? `${t.parserSourceAi} — ${llmSuggestionMeta.provider} (${llmSuggestionMeta.model})`
                    : t.parserSourceAi
                  : t.parserSourceOffline}
              </dd>
            </div>
            <div className="review-item">
              <dt>{t.detectedLangConfidence}</dt>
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
                <dt>{t.unassignedLabel}</dt>
                <dd className="status-err">{parsedResult.unassignedNumbers.join(', ')}</dd>
              </div>
            )}
          </dl>
          {parsedResult.warnings.length > 0 && (
            <div className="warning-banner" role="status">
              <strong>{t.warningsTitle}</strong>
              <ul className="compact-list">
                {parsedResult.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {activeSummaryRecord ? (
        <div className="staged-draft-box">
          <h3>
            {status === 'saved_local' ? t.persistedSummaryHeading : t.validatedSummaryHeading}
          </h3>
          <dl className="review-grid">
            <div className="review-item">
              <dt>{t.childName}</dt>
              <dd>{activeSummaryRecord.childName}</dd>
            </div>

            <div className="review-item">
              <dt>{t.canonicalAge}</dt>
              <dd>
                {activeSummaryRecord.ageMonths} {formT.months} ({activeSummaryRecord.ageInputValue}{' '}
                {activeSummaryRecord.ageInputUnit})
              </dd>
            </div>

            <div className="review-item">
              <dt>{t.weight}</dt>
              <dd>{activeSummaryRecord.weightKg} kg</dd>
            </div>

            <div className="review-item">
              <dt>{t.height}</dt>
              <dd>{activeSummaryRecord.heightCm} cm</dd>
            </div>

            <div className="review-item review-item-wide">
              <dt>{t.typedTranscript}</dt>
              <dd>{activeSummaryRecord.rawTranscript || t.noTranscript}</dd>
            </div>

            <div className="review-item review-item-wide">
              <dt>{t.demoMarker}</dt>
              <dd>isDemoData: {String(activeSummaryRecord.isDemoData)}</dd>
            </div>
          </dl>

          {screeningDisplay && (
            <div
              className={screeningDisplay.isAlert ? 'demo-alert-banner' : 'demo-ok-box'}
              role={screeningDisplay.isAlert ? 'alert' : 'note'}
              aria-label={DEMO_SCREENING_DISCLAIMER_TITLE}
            >
              <div className="demo-alert-header">
                <strong>{DEMO_SCREENING_DISCLAIMER_TITLE}</strong>
                <span className={`screening-pill ${screeningDisplay.pillClass}`}>
                  {screeningDisplay.badgeLabel}
                </span>
              </div>
              <p className="banner-subtext">{screeningDisplay.displayLabel}</p>
              {'triggerReason' in screeningDisplay && screeningDisplay.triggerReason && (
                <p className="banner-subtext">{screeningDisplay.triggerReason}</p>
              )}
              <p className="field-hint">
                {DEMO_SCREENING_DISCLAIMER_SUBTEXT}
              </p>
            </div>
          )}

          <DraftConfirmationPanel
            state={state}
            t={confirmT}
            onReplayReadback={onReplayReadback}
            onSkipReadback={onSkipReadback}
            onConfirm={onConfirm}
            onReject={onReject}
            onRetrySave={onRetrySave}
            onEditFromSaveError={onEditFromSaveError}
            onReloadCorrection={onReloadCorrection}
            onCancelCorrection={onCancelCorrection}
            onClearDraft={onClearDraft}
          />
        </div>
      ) : (
        <div className="pending-review-box">
          {state.rawTranscript.trim().length > 0 && (
            <p className="transcript-preview">
              <strong>{t.currentNotePrefix}</strong> &ldquo;{state.rawTranscript.trim()}&rdquo;
            </p>
          )}
          {state.missingFields.length > 0 ? (
            <p className="pending-summary">
              {t.missingFieldsPrefix}{' '}
              {state.missingFields.map((key) => formT.validationLabels[key]).join(', ')}.
            </p>
          ) : (
            <p className="pending-summary">{t.readyToStageHint}</p>
          )}
        </div>
      )}
    </section>
  );
}
