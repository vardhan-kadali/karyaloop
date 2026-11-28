import type {
  AppLanguage,
  ParsedGrowthFields,
  SampleVoiceClip
} from '../types/growth';
import { RAW_TRANSCRIPT_MAX_LENGTH } from '../utils/growthValidation';
import { SampleVoiceClips } from './SampleVoiceClips';
import { VoiceInputControls } from './VoiceInputControls';

interface TypedTranscriptPanelProps {
  language: AppLanguage;
  draftId: string;
  browserOnline: boolean;
  rawTranscript: string;
  transcriptError?: string;
  transcriptSubmitted: boolean;
  parsedResult: ParsedGrowthFields | null;
  extractionConflicts: string[];
  onLanguageChange: (language: AppLanguage) => void;
  onTranscriptChange: (rawTranscript: string) => void;
  onExtractFields: () => void;
  onFinalVoiceTranscript: (spokenTranscript: string) => void;
  onUseSampleClip: (clip: SampleVoiceClip) => void;
}

const LANGUAGE_OPTIONS: ReadonlyArray<{ code: AppLanguage; label: string }> = [
  { code: 'en', label: 'English (en-IN)' },
  { code: 'te', label: 'Telugu (te-IN)' },
  { code: 'hi', label: 'Hindi (hi-IN)' }
];

export function TypedTranscriptPanel({
  language,
  draftId,
  browserOnline,
  rawTranscript,
  transcriptError,
  transcriptSubmitted,
  parsedResult,
  extractionConflicts,
  onLanguageChange,
  onTranscriptChange,
  onExtractFields,
  onFinalVoiceTranscript,
  onUseSampleClip
}: TypedTranscriptPanelProps) {
  const isOverLimit = rawTranscript.length > RAW_TRANSCRIPT_MAX_LENGTH;
  const extractedCount = parsedResult ? 4 - parsedResult.missingFields.length : 0;

  return (
    <section className="card-panel" aria-labelledby="typed-transcript-heading">
      <div className="panel-header">
        <h2 id="typed-transcript-heading">1. Voice, Sample Clips &amp; Typed Note</h2>
        <span className="mode-badge">M3 Voice + Offline Parser</span>
      </div>

      <p className="panel-hint">
        Select Telugu, Hindi, or English and dictate via browser microphone, play an offline
        sample clip, or type directly below. Parsing stays 100% local and lands in{' '}
        <code>needs_review</code>.
      </p>

      <fieldset className="field-fieldset">
        <legend>Voice Locale &amp; Draft Language</legend>
        <div className="segmented-row" role="group" aria-label="Select voice and entry language">
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = language === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                className={`toggle-pill ${active ? 'toggle-pill-active' : ''}`}
                aria-pressed={active}
                onClick={() => onLanguageChange(opt.code)}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <VoiceInputControls
        language={language}
        draftId={draftId}
        browserOnline={browserOnline}
        onFinalVoiceTranscript={onFinalVoiceTranscript}
      />

      <div className="field-group">
        <label htmlFor="raw-transcript-input">Transcript / Typed Note (Offline Fallback)</label>
        <textarea
          id="raw-transcript-input"
          className={`text-input textarea-input ${transcriptError ? 'input-invalid' : ''}`}
          rows={3}
          value={rawTranscript}
          onChange={(event) => onTranscriptChange(event.target.value)}
          placeholder="Speak above or type here: Demo Ananya రెండున్నర years పదకొండున్నర kg నూట ఇరవై cm"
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
            {rawTranscript.length} / {RAW_TRANSCRIPT_MAX_LENGTH} characters
          </span>
        </div>
        {transcriptError && (
          <p id="transcript-error" className="field-error" role="alert">
            {transcriptError}
          </p>
        )}
      </div>

      <div className="action-row">
        <button type="button" className="btn-secondary" onClick={onExtractFields}>
          Extract Fields
        </button>
      </div>

      {transcriptSubmitted && !transcriptError && parsedResult && (
        <div className="info-banner" role="status" aria-live="polite">
          <strong>
            Extracted {extractedCount}/4 fields ({parsedResult.detectedLanguage}, confidence:{' '}
            {parsedResult.confidence}) — review below before staging.
          </strong>
          {parsedResult.unassignedNumbers.length > 0 && (
            <p className="banner-subtext">
              Unassigned numbers (never auto-assigned):{' '}
              <strong>{parsedResult.unassignedNumbers.join(', ')}</strong>
            </p>
          )}
          {extractionConflicts.length > 0 && (
            <p className="banner-subtext">
              Existing manual edits were preserved where parser output conflicted; verify fields
              below.
            </p>
          )}
        </div>
      )}

      <SampleVoiceClips onUseClip={onUseSampleClip} />
    </section>
  );
}
