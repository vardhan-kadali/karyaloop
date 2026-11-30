import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppUiTranslations } from '../i18n/translations';
import type { AppLanguage, VoiceCaptureStatus } from '../types/growth';
import {
  detectVoiceSupport,
  startSpeechSession,
  VOICE_LOCALE_LABELS,
  type VoiceSessionHandle
} from '../voice/speechController';
import {
  subscribeAudioCaptureBusy,
  subscribeDictationAbort
} from '../voice/speechSynthesis';

interface VoiceInputControlsProps {
  language: AppLanguage;
  draftId: string;
  browserOnline: boolean;
  disabled?: boolean;
  t: AppUiTranslations['voice'];
  onFinalVoiceTranscript: (spokenTranscript: string) => void;
}

export function VoiceInputControls({
  language,
  draftId,
  browserOnline,
  disabled = false,
  t,
  onFinalVoiceTranscript
}: VoiceInputControlsProps) {
  const support = useMemo(() => detectVoiceSupport(), []);
  const [status, setStatus] = useState<VoiceCaptureStatus>(() =>
    support.supported ? 'idle' : 'unsupported'
  );
  const [interimText, setInterimText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(() => support.reason);
  const [audioBusyReason, setAudioBusyReason] = useState<string | null>(null);

  const sessionRef = useRef<VoiceSessionHandle | null>(null);
  const startLockRef = useRef(false);
  const onFinalRef = useRef(onFinalVoiceTranscript);

  useEffect(() => {
    onFinalRef.current = onFinalVoiceTranscript;
  }, [onFinalVoiceTranscript]);

  const abortActiveSession = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.abort();
      sessionRef.current = null;
    }
    startLockRef.current = false;
    setInterimText('');
  }, []);

  // Half-duplex coordination: abort M3 dictation cleanly before M4 read-back speaks
  useEffect(() => {
    const unsubAbort = subscribeDictationAbort(() => {
      abortActiveSession();
      setStatus(support.supported ? 'idle' : 'unsupported');
    });
    const unsubBusy = subscribeAudioCaptureBusy((reason) => {
      setAudioBusyReason(reason);
    });
    return () => {
      unsubAbort();
      unsubBusy();
    };
  }, [abortActiveSession, support.supported]);

  // Abort active mic when language switches, draft resets, or component unmounts
  useEffect(() => {
    abortActiveSession();
    setStatus(support.supported ? 'idle' : 'unsupported');
    setErrorMessage(support.reason);
    return () => {
      abortActiveSession();
    };
  }, [language, draftId, support.supported, support.reason, abortActiveSession]);

  const handleToggleMic = () => {
    if (!support.supported || !support.constructor) {
      setStatus('unsupported');
      setErrorMessage(support.reason);
      return;
    }

    if (status === 'listening' || status === 'starting') {
      sessionRef.current?.stop();
      return;
    }

    if (startLockRef.current || status === 'stopping' || audioBusyReason || disabled) {
      return;
    }

    startLockRef.current = true;
    setErrorMessage(null);
    setInterimText('');

    let terminatedSync = false;
    const handle = startSpeechSession(support.constructor, language, {
      onStatusChange: (nextStatus) => {
        setStatus((prev) =>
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
        setInterimText(interim);
      },
      onFinalTranscript: (finalChunk) => {
        onFinalRef.current(finalChunk);
      },
      onError: (details) => {
        terminatedSync = true;
        setStatus(details.status);
        setErrorMessage(details.message);
        startLockRef.current = false;
        sessionRef.current = null;
      }
    });

    if (!terminatedSync) {
      sessionRef.current = handle;
    }
  };

  const isListening = status === 'listening';
  const isBusyTransition = status === 'starting' || status === 'stopping';
  const localeLabel = VOICE_LOCALE_LABELS[language];

  const statusText =
    status === 'listening'
      ? `${t.statusListening} (${localeLabel})...`
      : status === 'starting'
        ? `${t.statusStarting} (${localeLabel})...`
        : status === 'stopping'
          ? t.statusStopping
          : status === 'permission_denied'
            ? t.statusDenied
            : status === 'error'
              ? t.statusError
              : status === 'unsupported'
                ? t.statusUnsupported
                : `${t.statusReady} (${localeLabel})`;

  return (
    <div className="voice-controls-box">
      <div className="voice-action-header">
        <button
          type="button"
          className={`mic-btn ${isListening ? 'mic-btn-active' : ''}`}
          disabled={
            disabled || !support.supported || status === 'stopping' || Boolean(audioBusyReason)
          }
          aria-pressed={isListening}
          onClick={handleToggleMic}
        >
          {isListening
            ? `${t.stopMic} (${localeLabel})`
            : status === 'starting'
              ? t.startingMic
              : status === 'stopping'
                ? t.stoppingMic
                : `${t.startMic} (${localeLabel})`}
        </button>

        <span
          className={`voice-status-pill ${
            isListening
              ? 'voice-pill-live'
              : status === 'permission_denied' || status === 'error' || status === 'unsupported'
                ? 'voice-pill-warn'
                : 'voice-pill-idle'
          }`}
          role="status"
          aria-live="polite"
        >
          {statusText}
        </span>
      </div>

      <p className="voice-privacy-note">
        <strong>{t.privacyPrefix}</strong> {t.privacyBody}{' '}
        {!isBusyTransition && t.privacyOfflineFallback}
      </p>

      {audioBusyReason && (
        <p className="warning-banner" role="status">
          {audioBusyReason}
        </p>
      )}

      {!browserOnline && support.supported && (
        <p className="warning-banner" role="status">
          {t.offlineWarning}
        </p>
      )}

      {interimText.length > 0 && (
        <div className="interim-box" role="status" aria-live="polite">
          <span className="interim-label">{t.interimLabel}</span>{' '}
          <span>&ldquo;{interimText}&rdquo;</span>
        </div>
      )}

      {errorMessage && (
        <p className="error-summary" role="alert">
          {errorMessage}
        </p>
      )}
    </div>
  );
}
