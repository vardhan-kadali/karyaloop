import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppUiTranslations } from '../i18n/translations';
import { matchConfirmationKeyword } from '../parser/confirmationMatcher';
import type {
  ConfirmationMethod,
  GrowthEntryWorkflowState,
  VoiceCaptureStatus
} from '../types/growth';
import {
  detectVoiceSupport,
  startSpeechSession,
  VOICE_LOCALE_LABELS,
  type VoiceSessionHandle
} from '../voice/speechController';

interface DraftConfirmationPanelProps {
  state: GrowthEntryWorkflowState;
  t: AppUiTranslations['confirm'];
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

export function DraftConfirmationPanel({
  state,
  t,
  onReplayReadback,
  onSkipReadback,
  onConfirm,
  onReject,
  onRetrySave,
  onEditFromSaveError,
  onReloadCorrection,
  onCancelCorrection,
  onClearDraft
}: DraftConfirmationPanelProps) {
  const {
    status,
    language,
    draftId,
    readback,
    confirmation,
    validatedDraft,
    lastSavedRecord,
    saveError,
    saveErrorCode
  } = state;

  const support = useMemo(() => detectVoiceSupport(), []);
  const [micStatus, setMicStatus] = useState<VoiceCaptureStatus>(() =>
    support.supported ? 'idle' : 'unsupported'
  );
  const [interimHeard, setInterimHeard] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [unrecognizedSpeech, setUnrecognizedSpeech] = useState<string | null>(null);

  const sessionRef = useRef<VoiceSessionHandle | null>(null);
  const startLockRef = useRef(false);
  const onConfirmRef = useRef(onConfirm);
  const onRejectRef = useRef(onReject);

  useEffect(() => {
    onConfirmRef.current = onConfirm;
  }, [onConfirm]);

  useEffect(() => {
    onRejectRef.current = onReject;
  }, [onReject]);

  const abortConfirmMic = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.abort();
      sessionRef.current = null;
    }
    startLockRef.current = false;
    setInterimHeard('');
    setMicStatus(support.supported ? 'idle' : 'unsupported');
  }, [support.supported]);

  // Half-duplex & cleanup: abort confirmation mic whenever leaving awaiting_confirmation, switching language, changing draft, or unmounting
  useEffect(() => {
    if (status !== 'awaiting_confirmation') {
      abortConfirmMic();
      setMicError(null);
      setUnrecognizedSpeech(null);
    }
    return () => {
      abortConfirmMic();
    };
  }, [status, language, draftId, abortConfirmMic]);

  const handleToggleConfirmMic = () => {
    if (status !== 'awaiting_confirmation') {
      return;
    }

    if (!support.supported || !support.constructor) {
      setMicStatus('unsupported');
      setMicError(support.reason);
      return;
    }

    if (micStatus === 'listening' || micStatus === 'starting') {
      sessionRef.current?.stop();
      return;
    }

    if (startLockRef.current || micStatus === 'stopping') {
      return;
    }

    startLockRef.current = true;
    setMicError(null);
    setUnrecognizedSpeech(null);
    setInterimHeard('');

    let terminatedSync = false;
    const handle = startSpeechSession(support.constructor, language, {
      onStatusChange: (nextStatus) => {
        setMicStatus((prev) =>
          prev === 'listening' && nextStatus === 'starting' ? 'listening' : nextStatus
        );
        if (
          nextStatus === 'idle' ||
          nextStatus === 'error' ||
          nextStatus === 'permission_denied' ||
          nextStatus === 'unsupported'
        ) {
          startLockRef.current = false;
          sessionRef.current = null;
        }
      },
      onInterimTranscript: (interim) => {
        // Partial/interim speech is preview-only and never confirms or rejects
        setInterimHeard(interim);
      },
      onFinalTranscript: (finalChunk) => {
        const match = matchConfirmationKeyword(finalChunk);
        if (match.intent === 'confirm') {
          setUnrecognizedSpeech(null);
          abortConfirmMic();
          onConfirmRef.current('voice', match.matchedKeyword);
          return;
        }

        if (match.intent === 'reject') {
          setUnrecognizedSpeech(null);
          abortConfirmMic();
          onRejectRef.current(match.matchedKeyword);
          return;
        }

        setUnrecognizedSpeech(
          `Ignored "${finalChunk.trim()}" — only an exact standalone Yes/Avunu/Haan or No/Kaadu/Nahi phrase confirms or rejects.`
        );
      },
      onError: (details) => {
        terminatedSync = true;
        setMicStatus(details.status);
        setMicError(details.message);
        startLockRef.current = false;
        sessionRef.current = null;
      }
    });

    if (!terminatedSync) {
      sessionRef.current = handle;
    }
  };

  if (!validatedDraft && !(status === 'saved_local' && lastSavedRecord)) {
    return null;
  }

  const localeLabel = VOICE_LOCALE_LABELS[language];
  const isListening = micStatus === 'listening';

  return (
    <div className="confirm-panel" aria-label={t.heading}>
      <div className="confirm-header-row">
        <h3>{t.heading}</h3>
        {readback.voiceLangUsed && (
          <span className="mode-badge">TTS: {readback.voiceLangUsed}</span>
        )}
      </div>

      {readback.text && (
        <div className="readback-script-box">
          <span className="interim-label">
            {t.spokenSummaryPrefix} ({localeLabel}):
          </span>
          <p className="readback-script-text">&ldquo;{readback.text}&rdquo;</p>
        </div>
      )}

      {readback.reason && (
        <p className="warning-banner" role="status" aria-live="polite">
          {readback.reason}
        </p>
      )}

      {status === 'speaking_readback' && (
        <div className="confirm-speaking-box" role="status" aria-live="polite">
          <p className="confirm-instruction">{t.speakingNote}</p>
          <div className="confirm-actions-row">
            <button type="button" className="btn-secondary" onClick={onSkipReadback}>
              {t.skipReadbackBtn}
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onReject(null)}
            >
              {t.cancelEditBtn}
            </button>
          </div>
        </div>
      )}

      {status === 'awaiting_confirmation' && (
        <div className="confirm-awaiting-box">
          <p className="confirm-instruction">
            {t.awaitingPromptPrefix} ({t.phraseHints[language]})
          </p>

          <div className="confirm-actions-row">
            <button
              type="button"
              className="btn-primary confirm-yes-btn"
              onClick={() => {
                abortConfirmMic();
                onConfirm('button', null);
              }}
            >
              {t.yesTapBtn}
            </button>
            <button
              type="button"
              className="btn-secondary confirm-no-btn"
              onClick={() => {
                abortConfirmMic();
                onReject(null);
              }}
            >
              {t.noTapBtn}
            </button>
          </div>

          <div className="confirm-voice-row">
            <button
              type="button"
              className={`mic-btn ${isListening ? 'mic-btn-active' : ''}`}
              disabled={!support.supported || micStatus === 'stopping'}
              aria-pressed={isListening}
              onClick={handleToggleConfirmMic}
            >
              {isListening
                ? `${t.stopVoiceConfirm} (${localeLabel})`
                : micStatus === 'starting'
                  ? t.startingVoiceConfirm
                  : micStatus === 'stopping'
                    ? t.stoppingVoiceConfirm
                    : `${t.startVoiceConfirm} (${localeLabel})`}
            </button>

            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                abortConfirmMic();
                onReplayReadback();
              }}
            >
              {t.replayReadbackBtn}
            </button>
          </div>

          {!support.supported && support.reason && (
            <p className="field-hint">{support.reason}</p>
          )}

          {interimHeard.length > 0 && (
            <div className="interim-box" role="status" aria-live="polite">
              <span className="interim-label">{t.confirmInterimLabel}</span>{' '}
              <span>&ldquo;{interimHeard}&rdquo;</span>
            </div>
          )}

          {unrecognizedSpeech && (
            <p className="warning-banner" role="status" aria-live="polite">
              {unrecognizedSpeech}
            </p>
          )}

          {micError && (
            <p className="error-summary" role="alert">
              {micError}
            </p>
          )}
        </div>
      )}

      {status === 'confirmed_unsaved' && confirmation && (
        <div className="confirmed-unsaved-banner" role="status" aria-live="polite">
          <strong>{t.confirmedUnsavedTitle}</strong>
          <p className="banner-subtext">
            <strong>
              {confirmation.confirmationMethod === 'voice'
                ? `voice ("${confirmation.confirmationKeyword ?? 'confirmed'}")`
                : 'Yes button tap'}
            </strong>{' '}
            &middot; <span className="mono-text">{confirmation.confirmedAt}</span>
          </p>
        </div>
      )}

      {status === 'saving' && (
        <div className="info-banner" role="status" aria-live="polite">
          <strong>{t.savingTitle}</strong>
          <p className="banner-subtext">
            UUID <span className="mono-text">{draftId}</span>
          </p>
        </div>
      )}

      {status === 'saved_local' && lastSavedRecord && (
        <div className="confirmed-unsaved-banner" role="status" aria-live="polite">
          <strong>{t.savedLocalTitle}</strong>
          <p className="banner-subtext">
            <strong>{lastSavedRecord.childName}</strong> (
            <span className="mono-text">{lastSavedRecord.id}</span>) &middot;{' '}
            <code>{lastSavedRecord.syncStatus}</code> &middot;{' '}
            {lastSavedRecord.confirmationMethod === 'voice'
              ? `voice "${lastSavedRecord.confirmationKeyword ?? ''}"`
              : 'Yes button tap'}{' '}
            &middot; <span className="mono-text">{lastSavedRecord.confirmedAt}</span>
          </p>
          <div className="confirm-actions-row">
            <button type="button" className="btn-primary" onClick={onClearDraft}>
              {t.startNewDraftBtn}
            </button>
          </div>
        </div>
      )}

      {status === 'save_error' && (
        <div className="error-summary" role="alert">
          <strong>
            {saveErrorCode === 'STALE_CORRECTION' ? t.staleErrorTitle : t.saveErrorTitle}
          </strong>
          <p className="banner-subtext">
            {saveError ?? 'IndexedDB storage write failed.'}
          </p>
          {confirmation && (
            <p className="banner-subtext">
              UUID <span className="mono-text">{draftId}</span> &middot;{' '}
              <span className="mono-text">{confirmation.confirmedAt}</span>
            </p>
          )}
          {saveErrorCode === 'STALE_CORRECTION' ? (
            <div className="confirm-actions-row">
              <button type="button" className="btn-primary" onClick={onReloadCorrection}>
                {t.reloadCorrectionBtn}
              </button>
              <button type="button" className="btn-secondary" onClick={onCancelCorrection}>
                {t.cancelEditBtn}
              </button>
            </div>
          ) : (
            <div className="confirm-actions-row">
              <button type="button" className="btn-primary" onClick={onRetrySave}>
                {t.retrySaveBtn}
              </button>
              <button type="button" className="btn-secondary" onClick={onEditFromSaveError}>
                {t.editSaveErrorBtn}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
