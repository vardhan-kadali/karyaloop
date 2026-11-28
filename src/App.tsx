import { useCallback, useEffect, useReducer, useState } from 'react';
import { DraftReviewCard } from './components/DraftReviewCard';
import { GrowthEntryForm } from './components/GrowthEntryForm';
import { type ApiReachability, SystemReadinessCard } from './components/SystemReadinessCard';
import { TypedTranscriptPanel } from './components/TypedTranscriptPanel';
import {
  createInitialWorkflowState,
  type EditableTextField,
  entryPipelineReducer
} from './state/entryPipeline';
import type {
  AgeUnit,
  AppLanguage,
  HealthPayload,
  SampleVoiceClip
} from './types/growth';
import { createDraftId } from './utils/growthValidation';

export function App() {
  const [apiStatus, setApiStatus] = useState<ApiReachability>('checking');
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [workflowState, dispatch] = useReducer(
    entryPipelineReducer,
    undefined,
    () => createInitialWorkflowState(createDraftId())
  );

  const checkHealth = useCallback(async () => {
    setApiStatus('checking');
    setHealthError(null);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3000);

    try {
      const response = await fetch('/api/health', {
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as HealthPayload;
      setHealth(data);
      setApiStatus(data.status === 'ok' ? 'reachable' : 'unreachable');
    } catch (err) {
      setHealth(null);
      setApiStatus('unreachable');
      setHealthError(err instanceof Error ? err.message : 'Health probe failed');
    } finally {
      window.clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleLanguageChange = useCallback((language: AppLanguage) => {
    dispatch({ type: 'SET_LANGUAGE', language });
  }, []);

  const handleTranscriptChange = useCallback((rawTranscript: string) => {
    dispatch({ type: 'UPDATE_TRANSCRIPT', rawTranscript });
  }, []);

  const handleExtractFields = useCallback(() => {
    dispatch({ type: 'EXTRACT_TRANSCRIPT' });
  }, []);

  const handleFinalVoiceTranscript = useCallback((spokenTranscript: string) => {
    dispatch({ type: 'APPLY_VOICE_TRANSCRIPT', spokenTranscript });
  }, []);

  const handleUseSampleClip = useCallback((clip: SampleVoiceClip) => {
    dispatch({
      type: 'APPLY_SAMPLE_CLIP',
      transcript: clip.transcript,
      language: clip.language
    });
  }, []);

  const handleFieldChange = useCallback((field: EditableTextField, value: string) => {
    dispatch({ type: 'UPDATE_FIELD', field, value });
  }, []);

  const handleAgeUnitChange = useCallback((ageInputUnit: AgeUnit) => {
    dispatch({ type: 'UPDATE_AGE_UNIT', ageInputUnit });
  }, []);

  const handleSubmitReview = useCallback(() => {
    dispatch({ type: 'VALIDATE_AND_STAGE_REVIEW' });
  }, []);

  const handleClearDraft = useCallback(() => {
    dispatch({ type: 'CLEAR_DRAFT', draftId: createDraftId() });
  }, []);

  return (
    <main className="app-shell">
      <header className="hero-card">
        <span className="pill-badge">M3 VOICE + SAMPLES + PARSER</span>
        <h1>KaryaLoop</h1>
        <p className="tagline">&ldquo;Speak once. Works offline. Syncs later.&rdquo;</p>
        <p className="subtitle">
          Voice-first, offline-first child growth entry prototype for Anganwadi workers.
        </p>
      </header>

      <section className="notice-banner" role="note" aria-label="Prototype Disclaimer">
        <strong>SYNTHETIC DEMO PROTOTYPE ONLY</strong>
        <span>
          Do not enter real children&apos;s personal data (PII) or clinical health records.
        </span>
      </section>

      <SystemReadinessCard
        apiStatus={apiStatus}
        health={health}
        healthError={healthError}
        browserOnline={browserOnline}
        onRefresh={() => void checkHealth()}
      />

      <TypedTranscriptPanel
        language={workflowState.language}
        draftId={workflowState.draftId}
        browserOnline={browserOnline}
        rawTranscript={workflowState.rawTranscript}
        transcriptError={workflowState.errors.rawTranscript}
        transcriptSubmitted={workflowState.transcriptSubmitted}
        parsedResult={workflowState.parsedResult}
        extractionConflicts={workflowState.extractionConflicts}
        onLanguageChange={handleLanguageChange}
        onTranscriptChange={handleTranscriptChange}
        onExtractFields={handleExtractFields}
        onFinalVoiceTranscript={handleFinalVoiceTranscript}
        onUseSampleClip={handleUseSampleClip}
      />

      <GrowthEntryForm
        formValues={workflowState.formValues}
        errors={workflowState.errors}
        status={workflowState.status}
        priorReviewCleared={workflowState.priorReviewCleared}
        extractionConflicts={workflowState.extractionConflicts}
        onFieldChange={handleFieldChange}
        onAgeUnitChange={handleAgeUnitChange}
        onSubmitReview={handleSubmitReview}
        onClearDraft={handleClearDraft}
      />

      <DraftReviewCard state={workflowState} />
    </main>
  );
}
