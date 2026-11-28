import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppLanguage, VoiceCaptureStatus } from '../types/growth';
import {
  detectVoiceSupport,
  startSpeechSession,
  VOICE_LOCALE_LABELS,
  type VoiceSessionHandle
} from '../voice/speechController';

interface VoiceInputControlsProps {
  language: AppLanguage;
  draftId: string;
  browserOnline: boolean;
  onFinalVoiceTranscript: (spokenTranscript: string) => void;
}

export function VoiceInputControls({
  language,
  draftId,
  browserOnline,
  onFinalVoiceTranscript
}: VoiceInputControlsProps) {
  const support = useMemo(() => detectVoiceSupport(), []);
  const [status, setStatus] = useState<VoiceCaptureStatus>(() =>
    support.supported ? 'idle' : 'unsupported'
  );
  const [interimText, setInterimText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(() => support.reason);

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

    if (startLockRef.current || status === 'stopping') {
      return;
    }

    startLockRef.current = true;
    setErrorMessage(null);
    setInterimText('');

    const handle = startSpeechSession(support.constructor, language, {
      onStatusChange: (nextStatus) => {
        setStatus(nextStatus);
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
        setStatus(details.status);
        setErrorMessage(details.message);
        startLockRef.current = false;
        sessionRef.current = null;
      }
    });

    sessionRef.current = handle;
  };

  const isListening = status === 'listening';
  const isBusyTransition = status === 'starting' || status === 'stopping';
  const localeLabel = VOICE_LOCALE_LABELS[language];

  const statusText =
    status === 'listening'
      ? `Listening in ${localeLabel}...`
      : status === 'starting'
        ? `Starting mic (${localeLabel})...`
        : status === 'stopping'
          ? 'Finishing speech capture...'
          : status === 'permission_denied'
            ? 'Microphone permission denied'
            : status === 'error'
              ? 'Voice capture stopped with an issue'
              : status === 'unsupported'
                ? 'Browser SpeechRecognition unsupported'
                : `Ready (${localeLabel})`;

  return (
    <div className="voice-controls-box">
      <div className="voice-action-header">
        <button
          type="button"
          className={`mic-btn ${isListening ? 'mic-btn-active' : ''}`}
          disabled={!support.supported || status === 'stopping'}
          aria-pressed={isListening}
          onClick={handleToggleMic}
        >
          {isListening
            ? `Stop Mic (${localeLabel})`
            : status === 'starting'
              ? 'Starting Mic...'
              : status === 'stopping'
                ? 'Stopping Mic...'
                : `Start Mic (${localeLabel})`}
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
        <strong>Privacy &amp; Network Note:</strong> KaryaLoop does not record or upload audio.
        Browser Web Speech recognition may stream microphone audio to your browser vendor&apos;s
        cloud service and usually requires internet (unlike local <code>/api/health</code>).{' '}
        {!isBusyTransition && 'Typed input and sample transcripts remain available offline.'}
      </p>

      {!browserOnline && support.supported && (
        <p className="warning-banner" role="status">
          Browser network hint is offline — live cloud speech recognition may fail. Use bundled
          sample clips or typed entry below (100% offline).
        </p>
      )}

      {interimText.length > 0 && (
        <div className="interim-box" role="status" aria-live="polite">
          <span className="interim-label">Interim Speech (not yet finalized or parsed):</span>{' '}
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
