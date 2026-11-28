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
 * Tracks SpeechRecognitionResultList indices inside a single session to deduplicate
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

export function startSpeechSession(
  ConstructorFn: SpeechRecognitionConstructor,
  language: AppLanguage,
  callbacks: VoiceSessionCallbacks,
  stopWatchdogMs = 2000
): VoiceSessionHandle {
  const recognition: SpeechRecognitionLike = new ConstructorFn();
  recognition.lang = getVoiceLocale(language);
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  const tracker = new SpeechResultTracker();
  let ended = false;
  let hasTerminalError = false;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;

  const clearStopTimer = () => {
    if (stopTimer !== null) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
  };

  const cleanupListeners = () => {
    recognition.onstart = null;
    recognition.onend = null;
    recognition.onresult = null;
    recognition.onerror = null;
  };

  recognition.onstart = () => {
    if (ended) {
      return;
    }
    callbacks.onStatusChange('listening');
  };

  recognition.onresult = (event) => {
    if (ended) {
      return;
    }
    const { finalDelta, interimText } = tracker.processEvent(event);
    callbacks.onInterimTranscript(interimText);
    if (finalDelta.length > 0) {
      callbacks.onFinalTranscript(finalDelta);
    }
  };

  recognition.onerror = (event) => {
    if (ended) {
      return;
    }
    const details = mapSpeechError(event);
    if (details.ignored) {
      return;
    }
    hasTerminalError = true;
    clearStopTimer();
    callbacks.onInterimTranscript('');
    callbacks.onError(details);
  };

  recognition.onend = () => {
    if (ended) {
      return;
    }
    ended = true;
    clearStopTimer();
    cleanupListeners();
    callbacks.onInterimTranscript('');
    if (!hasTerminalError) {
      callbacks.onStatusChange('idle');
    }
  };

  callbacks.onStatusChange('starting');

  try {
    recognition.start();
  } catch (err) {
    ended = true;
    cleanupListeners();
    const errName = err instanceof Error ? err.name : '';
    const errMessage = err instanceof Error ? err.message : 'Unable to start voice recognition';
    const isPermissionErr = errName === 'NotAllowedError' || errName === 'SecurityError';
    callbacks.onError({
      code: isPermissionErr ? 'PERMISSION_DENIED' : 'START_FAILED',
      status: isPermissionErr ? 'permission_denied' : 'error',
      ignored: false,
      message: isPermissionErr
        ? 'Microphone access was denied by browser policy. Allow Microphone in site settings and retry, or use typed input below.'
        : `Could not start microphone (${errMessage}). Use typed entry below.`
    });
  }

  return {
    stop: () => {
      if (ended) {
        return;
      }
      callbacks.onStatusChange('stopping');
      try {
        recognition.stop();
      } catch {
        // Ignore stop calls after recognition already transitioned
      }
      clearStopTimer();
      stopTimer = setTimeout(() => {
        if (!ended) {
          ended = true;
          cleanupListeners();
          callbacks.onInterimTranscript('');
          if (!hasTerminalError) {
            callbacks.onStatusChange('idle');
          }
        }
      }, stopWatchdogMs);
    },
    abort: () => {
      if (ended) {
        return;
      }
      ended = true;
      clearStopTimer();
      cleanupListeners();
      callbacks.onInterimTranscript('');
      try {
        recognition.abort();
      } catch {
        // Safe best-effort cleanup on unmount/language change
      }
    }
  };
}
