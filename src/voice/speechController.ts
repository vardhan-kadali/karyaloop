import type {
  AppLanguage,
  VoiceCaptureStatus,
  VoiceErrorCode,
  VoiceLocaleCode
} from '../types/growth';
import type {
  SpeechRecognitionConstructor,
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionEventLike,
  SpeechRecognitionLike,
  VoiceBrowserEnvironment
} from './speechTypes';

export const VOICE_LOCALE_BY_LANG: Record<AppLanguage, VoiceLocaleCode> = {
  en: 'en-IN',
  te: 'te-IN',
  hi: 'hi-IN'
};

export const VOICE_LOCALE_LABELS: Record<AppLanguage, string> = {
  en: 'English (en-IN)',
  te: 'Telugu (te-IN)',
  hi: 'Hindi (hi-IN)'
};

export const DEFAULT_STOP_WATCHDOG_MS = 2000;
export const DEFAULT_RESTART_DELAY_MS = 150;
export const DEFAULT_MAX_EMPTY_RESTARTS = 3;

export interface VoiceSupportInfo {
  supported: boolean;
  constructor: SpeechRecognitionConstructor | null;
  isSecureContext: boolean;
  navigatorOnlineHint: boolean;
  reason: string | null;
}

export interface VoiceErrorDetails {
  code: VoiceErrorCode;
  status: VoiceCaptureStatus;
  message: string;
  ignored: boolean;
}

export interface VoiceSessionCallbacks {
  onStatusChange: (status: VoiceCaptureStatus) => void;
  onInterimTranscript: (interim: string) => void;
  onFinalTranscript: (finalChunk: string) => void;
  onError: (details: VoiceErrorDetails) => void;
}

export interface VoiceSessionHandle {
  stop: () => void;
  abort: () => void;
}

export interface SpeechSessionOptions {
  stopWatchdogMs?: number;
  restartDelayMs?: number;
  maxConsecutiveEmptyRestarts?: number;
}

export function getVoiceLocale(language: AppLanguage): VoiceLocaleCode {
  return VOICE_LOCALE_BY_LANG[language];
}

export function detectVoiceSupport(env?: VoiceBrowserEnvironment): VoiceSupportInfo {
  const globalScope = globalThis as typeof globalThis & {
    window?: VoiceBrowserEnvironment;
    navigator?: { onLine?: boolean };
  };
  const resolvedEnv = env ?? globalScope.window;
  const navigatorOnlineHint =
    resolvedEnv?.navigator?.onLine ?? globalScope.navigator?.onLine ?? true;

  if (!resolvedEnv) {
    return {
      supported: false,
      constructor: null,
      isSecureContext: false,
      navigatorOnlineHint,
      reason: 'Browser window environment is unavailable for Web Speech API.'
    };
  }

  const isSecure = resolvedEnv.isSecureContext !== false;
  if (!isSecure) {
    return {
      supported: false,
      constructor: null,
      isSecureContext: false,
      navigatorOnlineHint,
      reason:
        'Microphone capture requires a secure context (https:// or http://localhost:3000). Use typed entry or sample clips below.'
    };
  }

  const Ctor =
    resolvedEnv.SpeechRecognition ?? resolvedEnv.webkitSpeechRecognition ?? null;
  if (!Ctor) {
    return {
      supported: false,
      constructor: null,
      isSecureContext: true,
      navigatorOnlineHint,
      reason:
        'This browser does not support Web Speech API (SpeechRecognition). Use typed entry or bundled sample clips below.'
    };
  }

  return {
    supported: true,
    constructor: Ctor,
    isSecureContext: true,
    navigatorOnlineHint,
    reason: null
  };
}

export function mapSpeechError(
  event: SpeechRecognitionErrorEventLike
): VoiceErrorDetails {
  switch (event.error) {
    case 'aborted':
      return {
        code: 'UNKNOWN_ERROR',
        status: 'idle',
        message: '',
        ignored: true
      };

    case 'not-allowed':
    case 'service-not-allowed':
      return {
        code: 'PERMISSION_DENIED',
        status: 'permission_denied',
        ignored: false,
        message:
          'Microphone permission was denied or blocked. Open browser site permissions for this URL, allow Microphone access, and tap Start Mic again — or type manually below.'
      };

    case 'network':
      return {
        code: 'NETWORK_ERROR',
        status: 'error',
        ignored: false,
        message:
          'Browser speech recognition could not reach its online speech service (network error). Local server readiness does not provide cloud ASR. Use typed input or sample clips below.'
      };

    case 'audio-capture':
      return {
        code: 'AUDIO_CAPTURE',
        status: 'error',
        ignored: false,
        message:
          'No active microphone was detected or another application is using it. Check device mic settings or use typed entry below.'
      };

    case 'no-speech':
      return {
        code: 'NO_SPEECH',
        status: 'error',
        ignored: false,
        message:
          'No speech was detected before timeout. Tap Start Mic and speak clearly, or type manually below.'
      };

    case 'language-not-supported':
      return {
        code: 'LANGUAGE_NOT_SUPPORTED',
        status: 'error',
        ignored: false,
        message:
          'The selected voice locale is not supported by this browser speech service. Switch language or use typed entry below.'
      };

    default:
      return {
        code: 'UNKNOWN_ERROR',
        status: 'error',
        ignored: false,
        message: event.message
          ? `Voice recognition failed (${event.error}: ${event.message}). Use typed entry below.`
          : `Voice recognition failed (${event.error || 'unknown error'}). Use typed entry below.`
      };
  }
}

function normalizeForComparison(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Extracts only the un-emitted suffix when a restarted attempt replays previous session chunks,
 * without stripping legitimate short tokens spoken intentionally across distinct turns.
 */
function deduplicateRestartChunk(
  logicalSessionCommitted: string,
  lastAttemptCommitted: string,
  incoming: string
): string {
  const cleanIncoming = incoming.replace(/\s+/g, ' ').trim();
  if (cleanIncoming.length === 0) {
    return '';
  }

  const normIncoming = normalizeForComparison(cleanIncoming);
  const normSession = normalizeForComparison(logicalSessionCommitted);
  const normLastAttempt = normalizeForComparison(lastAttemptCommitted);

  if (
    (normSession.length > 0 &&
      (normSession === normIncoming || normSession.endsWith(` ${normIncoming}`))) ||
    (normLastAttempt.length > 0 &&
      (normLastAttempt === normIncoming || normLastAttempt.endsWith(` ${normIncoming}`)))
  ) {
    return '';
  }

  if (normSession.length > 0 && normIncoming.startsWith(`${normSession} `)) {
    const collapsedSession = logicalSessionCommitted.replace(/\s+/g, ' ').trim();
    return cleanIncoming.slice(collapsedSession.length).trim();
  }

  if (normLastAttempt.length > 0 && normIncoming.startsWith(`${normLastAttempt} `)) {
    const collapsedLast = lastAttemptCommitted.replace(/\s+/g, ' ').trim();
    return cleanIncoming.slice(collapsedLast.length).trim();
  }

  return cleanIncoming;
}

/**
 * Safely appends finalized voice transcript to existing text, separated by a single space.
 * Prevents duplicate appending when Web Speech emits repeated chunks or cumulative prefixes.
 */
export function mergeSpokenTranscript(
  existingTranscript: string,
  incomingTranscript: string
): string {
  const incoming = incomingTranscript.replace(/\s+/g, ' ').trim();
  if (incoming.length === 0) {
    return existingTranscript;
  }

  const existingTrimmed = existingTranscript.trim();
  if (existingTrimmed.length === 0) {
    return incoming;
  }

  const normExisting = normalizeForComparison(existingTrimmed);
  const normIncoming = normalizeForComparison(incoming);

  // Exact match or consecutive identical repeat at end of existing text
  if (
    normExisting === normIncoming ||
    normExisting.endsWith(` ${normIncoming}`)
  ) {
    return existingTranscript;
  }

  // Cumulative ASR replay that repeats existing text as prefix ("Demo Sita 2 years")
  if (normIncoming.startsWith(`${normExisting} `)) {
    const collapsedExisting = existingTrimmed.replace(/\s+/g, ' ');
    const delta = incoming.slice(collapsedExisting.length).trim();
    if (delta.length === 0) {
      return existingTranscript;
    }
    return `${existingTrimmed} ${delta}`;
  }

  return `${existingTrimmed} ${incoming}`;
}

/**
 * Tracks SpeechRecognitionResultList indices inside a single session attempt to deduplicate
 * cumulative Android/Chrome final emissions and separate interim hypotheses.
 */
export class SpeechResultTracker {
  private committedIndices = new Set<number>();
  private committedSessionText = '';

  processEvent(event: SpeechRecognitionEventLike): {
    finalDelta: string;
    interimText: string;
  } {
    const startIdx = Math.max(0, event.resultIndex ?? 0);
    const interimParts: string[] = [];
    const newFinalDeltas: string[] = [];

    for (let i = startIdx; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (!result || result.length === 0) {
        continue;
      }
      const transcript = (result[0]?.transcript ?? '').replace(/\s+/g, ' ').trim();
      if (transcript.length === 0) {
        continue;
      }

      if (result.isFinal) {
        if (this.committedIndices.has(i)) {
          continue;
        }
        this.committedIndices.add(i);

        const nextSession = mergeSpokenTranscript(this.committedSessionText, transcript);
        if (nextSession !== this.committedSessionText) {
          const delta =
            this.committedSessionText.length === 0
              ? nextSession
              : nextSession.slice(this.committedSessionText.length).trim();
          this.committedSessionText = nextSession;
          if (delta.length > 0) {
            newFinalDeltas.push(delta);
          }
        }
      } else {
        interimParts.push(transcript);
      }
    }

    return {
      finalDelta: newFinalDeltas.join(' ').trim(),
      interimText: interimParts.join(' ').trim()
    };
  }
}

function cleanupRecognitionListeners(recognition: SpeechRecognitionLike | null): void {
  if (!recognition) {
    return;
  }
  recognition.onstart = null;
  recognition.onend = null;
  recognition.onresult = null;
  recognition.onerror = null;
}

export function startSpeechSession(
  ConstructorFn: SpeechRecognitionConstructor,
  language: AppLanguage,
  callbacks: VoiceSessionCallbacks,
  optionsOrWatchdogMs: number | SpeechSessionOptions = {}
): VoiceSessionHandle {
  const options: SpeechSessionOptions =
    typeof optionsOrWatchdogMs === 'number'
      ? { stopWatchdogMs: optionsOrWatchdogMs }
      : optionsOrWatchdogMs;

  const stopWatchdogMs = options.stopWatchdogMs ?? DEFAULT_STOP_WATCHDOG_MS;
  const restartDelayMs = options.restartDelayMs ?? DEFAULT_RESTART_DELAY_MS;
  const maxConsecutiveEmptyRestarts =
    options.maxConsecutiveEmptyRestarts ?? DEFAULT_MAX_EMPTY_RESTARTS;

  let disposed = false;
  let manualStopRequested = false;
  let terminalErrorOccurred = false;
  let hasEnteredListening = false;
  let activeAttemptId = 0;
  let currentRecognition: SpeechRecognitionLike | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  let consecutiveEmptyAttempts = 0;
  let lastRecoverableErrorType: 'no-speech' | 'aborted' | null = null;

  // Logical session history preserved across unexpected browser restarts
  let logicalSessionCommitted = '';
  let lastAttemptCommitted = '';

  const clearRestartTimer = () => {
    if (restartTimer !== null) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
  };

  const clearStopTimer = () => {
    if (stopTimer !== null) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
  };

  const launchAttempt = (isRestart: boolean) => {
    if (disposed || manualStopRequested || terminalErrorOccurred) {
      return;
    }

    const attemptId = ++activeAttemptId;
    const recognition: SpeechRecognitionLike = new ConstructorFn();
    recognition.lang = getVoiceLocale(language);
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    currentRecognition = recognition;

    const tracker = new SpeechResultTracker();
    let attemptEnded = false;
    let attemptSawSpeechResult = false;
    let attemptSawRecoverableIssue = false;
    let attemptFinalText = '';
    let firstEmissionInAttempt = true;

    const isStaleAttempt = () =>
      disposed || attemptEnded || attemptId !== activeAttemptId;

    recognition.onstart = () => {
      if (isStaleAttempt() || manualStopRequested) {
        return;
      }
      if (!hasEnteredListening) {
        hasEnteredListening = true;
        callbacks.onStatusChange('listening');
      }
    };

    recognition.onresult = (event) => {
      if (isStaleAttempt() || manualStopRequested) {
        return;
      }
      const { finalDelta, interimText } = tracker.processEvent(event);

      if (finalDelta.length > 0 || interimText.length > 0) {
        attemptSawSpeechResult = true;
        attemptSawRecoverableIssue = false;
        consecutiveEmptyAttempts = 0;
        lastRecoverableErrorType = null;
      }

      callbacks.onInterimTranscript(interimText);

      if (finalDelta.length > 0) {
        let deltaToEmit = finalDelta;
        if (isRestart && firstEmissionInAttempt) {
          deltaToEmit = deduplicateRestartChunk(
            logicalSessionCommitted,
            lastAttemptCommitted,
            finalDelta
          );
        }
        firstEmissionInAttempt = false;

        attemptFinalText = mergeSpokenTranscript(attemptFinalText, finalDelta);
        if (deltaToEmit.length > 0) {
          logicalSessionCommitted = mergeSpokenTranscript(
            logicalSessionCommitted,
            deltaToEmit
          );
          callbacks.onFinalTranscript(deltaToEmit);
        }
      }
    };

    recognition.onerror = (event) => {
      if (isStaleAttempt()) {
        return;
      }

      // Browser-emitted 'aborted' during explicit Stop Mic / abort is expected
      if (event.error === 'aborted' && (manualStopRequested || disposed)) {
        return;
      }

      // Treat mid-dictation no-speech / transient browser abort as recoverable up to circuit limit
      if (event.error === 'no-speech' || event.error === 'aborted') {
        attemptSawRecoverableIssue = true;
        lastRecoverableErrorType = event.error;
        callbacks.onInterimTranscript('');
        return;
      }

      // Genuine terminal failures: never restart or swallow
      terminalErrorOccurred = true;
      attemptEnded = true;
      disposed = true;
      if (currentRecognition === recognition) {
        currentRecognition = null;
      }
      clearRestartTimer();
      clearStopTimer();
      cleanupRecognitionListeners(recognition);
      callbacks.onInterimTranscript('');
      callbacks.onError(mapSpeechError(event));
    };

    recognition.onend = () => {
      if (isStaleAttempt()) {
        return;
      }

      attemptEnded = true;
      if (currentRecognition === recognition) {
        currentRecognition = null;
      }
      clearStopTimer();
      cleanupRecognitionListeners(recognition);
      callbacks.onInterimTranscript('');

      if (attemptFinalText.length > 0) {
        lastAttemptCommitted = attemptFinalText;
      }

      if (terminalErrorOccurred) {
        disposed = true;
        return;
      }

      if (manualStopRequested || disposed) {
        disposed = true;
        callbacks.onStatusChange('idle');
        return;
      }

      // Unexpected browser termination while user still intends to dictate
      if (!attemptSawSpeechResult || attemptSawRecoverableIssue) {
        consecutiveEmptyAttempts += 1;
      } else {
        consecutiveEmptyAttempts = 0;
      }

      if (consecutiveEmptyAttempts >= maxConsecutiveEmptyRestarts) {
        terminalErrorOccurred = true;
        disposed = true;
        const isNoSpeechLimit = lastRecoverableErrorType === 'no-speech';
        callbacks.onError({
          code: isNoSpeechLimit ? 'NO_SPEECH' : 'UNKNOWN_ERROR',
          status: 'error',
          ignored: false,
          message: isNoSpeechLimit
            ? 'Microphone stopped after repeated pauses with no speech detected. Tap Start Mic when ready to speak, or type manually below.'
            : 'Microphone stopped unexpectedly multiple times without capturing speech. Tap Start Mic to try again, or use typed input/samples below.'
        });
        return;
      }

      clearRestartTimer();
      restartTimer = setTimeout(() => {
        restartTimer = null;
        if (disposed || manualStopRequested || terminalErrorOccurred) {
          return;
        }
        launchAttempt(true);
      }, restartDelayMs);
    };

    if (!isRestart && !hasEnteredListening) {
      callbacks.onStatusChange('starting');
    }

    try {
      recognition.start();
    } catch (err) {
      attemptEnded = true;
      terminalErrorOccurred = true;
      disposed = true;
      if (currentRecognition === recognition) {
        currentRecognition = null;
      }
      clearRestartTimer();
      clearStopTimer();
      cleanupRecognitionListeners(recognition);
      callbacks.onInterimTranscript('');

      const errName = err instanceof Error ? err.name : '';
      const errMessage =
        err instanceof Error ? err.message : 'Unable to start voice recognition';
      const isPermissionErr =
        errName === 'NotAllowedError' || errName === 'SecurityError';
      callbacks.onError({
        code: isPermissionErr ? 'PERMISSION_DENIED' : 'START_FAILED',
        status: isPermissionErr ? 'permission_denied' : 'error',
        ignored: false,
        message: isPermissionErr
          ? 'Microphone access was denied by browser policy. Allow Microphone in site settings and retry, or use typed input below.'
          : `Could not start microphone (${errMessage}). Use typed entry below.`
      });
    }
  };

  launchAttempt(false);

  return {
    stop: () => {
      if (disposed || manualStopRequested) {
        return;
      }
      manualStopRequested = true;
      clearRestartTimer();

      const activeRec = currentRecognition;
      if (!activeRec) {
        // Stopped cleanly during the 150ms restart gap
        disposed = true;
        activeAttemptId += 1;
        callbacks.onInterimTranscript('');
        if (!terminalErrorOccurred) {
          callbacks.onStatusChange('idle');
        }
        return;
      }

      callbacks.onStatusChange('stopping');
      try {
        activeRec.stop();
      } catch {
        // Ignore stop calls if recognition already ended
      }

      clearStopTimer();
      stopTimer = setTimeout(() => {
        stopTimer = null;
        if (!disposed) {
          disposed = true;
          activeAttemptId += 1;
          cleanupRecognitionListeners(activeRec);
          if (currentRecognition === activeRec) {
            currentRecognition = null;
          }
          try {
            activeRec.abort();
          } catch {
            // Safe best-effort cleanup if stop hung
          }
          callbacks.onInterimTranscript('');
          if (!terminalErrorOccurred) {
            callbacks.onStatusChange('idle');
          }
        }
      }, stopWatchdogMs);
    },
    abort: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      manualStopRequested = true;
      activeAttemptId += 1;
      clearRestartTimer();
      clearStopTimer();

      const activeRec = currentRecognition;
      currentRecognition = null;
      cleanupRecognitionListeners(activeRec);
      callbacks.onInterimTranscript('');
      try {
        activeRec?.abort();
      } catch {
        // Safe best-effort cleanup on unmount/language change
      }
    }
  };
}
