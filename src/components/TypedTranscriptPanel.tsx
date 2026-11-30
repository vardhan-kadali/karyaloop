import type { AppUiTranslations } from '../i18n/translations';
import type {
  AppLanguage,
  HealthPayload,
  LlmSuggestionMeta,
  ParsedGrowthFields,
  SampleVoiceClip
} from '../types/growth';
import { RAW_TRANSCRIPT_MAX_LENGTH } from '../utils/growthValidation';
import { SampleVoiceClips } from './SampleVoiceClips';
import type { ApiReachability } from './SystemReadinessCard';
import { VoiceInputControls } from './VoiceInputControls';

interface TypedTranscriptPanelProps {
  language: AppLanguage;
  draftId: string;
  browserOnline: boolean;
  apiStatus: ApiReachability;
  health: HealthPayload | null;
  rawTranscript: string;
  transcriptError?: string;
  transcriptSubmitted: boolean;
  parsedResult: ParsedGrowthFields | null;
  llmSuggestionMeta: LlmSuggestionMeta | null;
  extractionConflicts: string[];
  isAiExtracting: boolean;
  aiExtractNotice: string | null;
  aiExtractError: string | null;
  disabled?: boolean;
  t: AppUiTranslations['transcript'];
  voiceT: AppUiTranslations['voice'];
  samplesT: AppUiTranslations['samples'];
  onLanguageChange: (language: AppLanguage) => void;
  onTranscriptChange: (rawTranscript: string) => void;
  onExtractFields: () => void;
  onExtractWithAi: () => void;
  onFinalVoiceTranscript: (spokenTranscript: string) => void;
  onUseSampleClip: (clip: SampleVoiceClip) => void;
}

const LANGUAGE_CODES: ReadonlyArray<AppLanguage> = ['en', 'te', 'hi'];

export function TypedTranscriptPanel({
  language,
  draftId,
  browserOnline,
  apiStatus,
  health,
  rawTranscript,
  transcriptError,
  transcriptSubmitted,
  parsedResult,
  llmSuggestionMeta,
  extractionConflicts,
  isAiExtracting,
  aiExtractNotice,
  aiExtractError,
  disabled = false,
  t,
  voiceT,
  samplesT,
  onLanguageChange,
  onTranscriptChange,
  onExtractFields,
  onExtractWithAi,
  onFinalVoiceTranscript,
  onUseSampleClip
}: TypedTranscriptPanelProps) {
  const isOverLimit = rawTranscript.length > RAW_TRANSCRIPT_MAX_LENGTH;
  const extractedCount = parsedResult ? 4 - parsedResult.missingFields.length : 0;
  const isAiSuggestion = parsedResult?.parserSource === 'llm_optional';

  const llmConfigured = Boolean(health?.llm.configured);
  const llmStatusBadge =
    health === null
      ? apiStatus === 'checking'
        ? '...'
        : 'key not set / offline'
      : llmConfigured
        ? llmSuggestionMeta
          ? `${llmSuggestionMeta.provider} (${llmSuggestionMeta.model})`
          : t.aiConfiguredNotice
        : 'key not set';

  return (
    <section className="card-panel" aria-labelledby="typed-transcript-heading">
      <div className="panel-header">
        <h2 id="typed-transcript-heading">{t.heading}</h2>
        <span className="mode-badge">{t.modeBadge}</span>
      </div>

      <p className="panel-hint">{t.hint}</p>

      <fieldset className="field-fieldset">
        <legend>{t.voiceLocaleLegend}</legend>
        <div className="segmented-row" role="group" aria-label={t.voiceLocaleAria}>
          {LANGUAGE_CODES.map((code) => {
            const active = language === code;
            return (
              <button
                key={code}
                type="button"
                className={`toggle-pill ${active ? 'toggle-pill-active' : ''}`}
                disabled={disabled}
                aria-pressed={active}
                onClick={() => onLanguageChange(code)}
              >
                {t.languageOptions[code]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <VoiceInputControls
        language={language}
        draftId={draftId}
        browserOnline={browserOnline}
        disabled={disabled}
        t={voiceT}
        onFinalVoiceTranscript={onFinalVoiceTranscript}
      />

      <div className="field-group">
        <label htmlFor="raw-transcript-input">{t.inputLabel}</label>
        <textarea
          id="raw-transcript-input"
          className={`text-input textarea-input ${transcriptError ? 'input-invalid' : ''}`}
          rows={3}
          disabled={disabled}
          value={rawTranscript}
          onChange={(event) => onTranscriptChange(event.target.value)}
          placeholder={t.placeholder}
          aria-invalid={Boolean(transcriptError)}
          aria-describedby={
            transcriptError ? 'transcript-counter transcript-error' : 'transcript-counter'
          }
        />
        <div className="meta-row">
          <span
            id="transcript-counter"
            className={`char-counter ${isOverLimit ? 'status-err' : ''}`}
          >
            {rawTranscript.length} / {RAW_TRANSCRIPT_MAX_LENGTH} {t.charactersLabel}
          </span>
        </div>
        {transcriptError && (
          <p id="transcript-error" className="field-error" role="alert">
            {transcriptError}
          </p>
        )}
      </div>

      <div className="action-row">
        <button
          type="button"
          className="btn-primary"
          disabled={disabled}
          onClick={onExtractFields}
        >
          {t.extractOfflineBtn}
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={disabled || isAiExtracting}
          onClick={onExtractWithAi}
        >
          {isAiExtracting ? t.extractAiLoadingBtn : t.extractAiBtn}
        </button>
      </div>

      <div className="ai-status-box" role="status" aria-live="polite">
        <span className="ai-status-line">
          <strong>{t.aiStatusPrefix}</strong>{' '}
          <span className={llmConfigured ? 'status-ok' : 'status-warn'}>
            {llmStatusBadge}
          </span>
        </span>
        <p className="field-hint">
          {health === null && apiStatus === 'unreachable'
            ? t.aiOfflineNotice
            : !llmConfigured
              ? t.aiKeyNotSetNotice
              : t.aiConfiguredNotice}
        </p>
      </div>

      {aiExtractError && (
        <p className="warning-banner" role="alert">
          {aiExtractError}
        </p>
      )}

      {aiExtractNotice && !aiExtractError && (
        <p className="info-banner" role="status" aria-live="polite">
          {aiExtractNotice}
        </p>
      )}

      {transcriptSubmitted && !transcriptError && parsedResult && (
        <div
          className={isAiSuggestion ? 'ai-suggestion-banner' : 'info-banner'}
          role="status"
          aria-live="polite"
        >
          {isAiSuggestion && (
            <p className="ai-suggestion-header">
              <strong>{t.aiSuggestionTitle}</strong>
              {llmSuggestionMeta && (
                <span className="mode-badge">
                  {llmSuggestionMeta.provider} &middot; {llmSuggestionMeta.model}
                </span>
              )}
            </p>
          )}
          <strong>
            {extractedCount}/4 ({parsedResult.detectedLanguage}, {parsedResult.confidence}){' '}
            {t.extractedSummarySuffix}
          </strong>
          {isAiSuggestion && <p className="banner-subtext">{t.aiSuggestionNote}</p>}
          {parsedResult.unassignedNumbers.length > 0 && (
            <p className="banner-subtext">
              {t.unassignedPrefix}{' '}
              <strong>{parsedResult.unassignedNumbers.join(', ')}</strong>
            </p>
          )}
          {extractionConflicts.length > 0 && (
            <p className="banner-subtext">{t.conflictsNotice}</p>
          )}
        </div>
      )}

      <SampleVoiceClips
        onUseClip={onUseSampleClip}
        disabled={disabled}
        t={samplesT}
      />
    </section>
  );
}
