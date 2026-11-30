import type {
  AppLanguage,
  ReadbackOutcome,
  ValidatedGrowthDraft,
  VoiceLocaleCode
} from '../types/growth';
import { getVoiceLocale, VOICE_LOCALE_LABELS } from './speechController';

export const DEFAULT_READBACK_COOLDOWN_MS = 350;
export const MIN_READBACK_WATCHDOG_MS = 4000;
export const READBACK_MS_PER_CHAR = 90;

export interface SpeechSynthesisVoiceLike {
  readonly lang: string;
  readonly name: string;
  readonly localService?: boolean;
  readonly default?: boolean;
}

export interface SpeechSynthesisUtteranceLike {
  text: string;
  lang: string;
  voice: SpeechSynthesisVoiceLike | null;
  rate: number;
  pitch: number;
  onend: (() => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
}

export type SpeechSynthesisUtteranceConstructor = new (
  text?: string
) => SpeechSynthesisUtteranceLike;

export interface SpeechSynthesisLike {
  speak(utterance: SpeechSynthesisUtteranceLike): void;
  cancel(): void;
  getVoices(): SpeechSynthesisVoiceLike[];
}

export interface SpeechSynthesisEnvironment {
  speechSynthesis?: SpeechSynthesisLike;
  SpeechSynthesisUtterance?: SpeechSynthesisUtteranceConstructor;
}

export interface ReadbackCompletionDetails {
  outcome: Exclude<ReadbackOutcome, 'idle' | 'speaking' | 'skipped' | 'cancelled'>;
  spoken: boolean;
  reason: string | null;
  voiceLangUsed: VoiceLocaleCode | null;
}

export interface ReadbackSessionOptions {
  cooldownMs?: number;
  watchdogMs?: number;
  env?: SpeechSynthesisEnvironment;
}

export interface ReadbackSessionHandle {
  cancel: () => void;
}

const dictationAbortListeners = new Set<() => void>();
const audioBusyListeners = new Set<(reason: string | null) => void>();
let currentAudioBusyReason: string | null = null;

/**
 * Registers active dictation controllers so M4 read-back enforces half-duplex mic shutdown.
 */
export function subscribeDictationAbort(listener: () => void): () => void {
  dictationAbortListeners.add(listener);
  return () => {
    dictationAbortListeners.delete(listener);
  };
}

export function requestDictationAbort(): void {
  for (const listener of Array.from(dictationAbortListeners)) {
    listener();
  }
}

export function subscribeAudioCaptureBusy(
  listener: (reason: string | null) => void
): () => void {
  audioBusyListeners.add(listener);
  listener(currentAudioBusyReason);
  return () => {
    audioBusyListeners.delete(listener);
  };
}

export function setAudioCaptureBusyReason(reason: string | null): void {
  currentAudioBusyReason = reason;
  for (const listener of Array.from(audioBusyListeners)) {
    listener(reason);
  }
}

/**
 * Adaptive timeout prevents Chrome speechSynthesis onend hangs from stranding the UI.
 */
export function computeReadbackWatchdogMs(text: string): number {
  return Math.max(MIN_READBACK_WATCHDOG_MS, text.length * READBACK_MS_PER_CHAR);
}

/**
 * Formats all four validated child growth fields into localized read-back text.
 */
export function buildReadbackSummary(draft: ValidatedGrowthDraft): string {
  if (draft.language === 'te') {
    const ageUnitLabel = draft.ageInputUnit === 'years' ? 'సంవత్సరాలు' : 'నెలలు';
    const canonicalNote =
      draft.ageInputUnit === 'years' ? ` (${draft.ageMonths} నెలలు)` : '';
    return (
      `దయచేసి వివరాలను నిర్ధారించండి. ` +
      `పేరు: ${draft.childName}. ` +
      `వయసు: ${draft.ageInputValue} ${ageUnitLabel}${canonicalNote}. ` +
      `బరువు: ${draft.weightKg} కిలోలు. ` +
      `ఎత్తు: ${draft.heightCm} సెంటీమీటర్లు. ` +
      `సరిగ్గా ఉంటే అవును అని చెప్పండి లేదా మార్చడానికి కాదు అని చెప్పండి.`
    );
  }

  if (draft.language === 'hi') {
    const ageUnitLabel = draft.ageInputUnit === 'years' ? 'साल' : 'महीने';
    const canonicalNote =
      draft.ageInputUnit === 'years' ? ` (${draft.ageMonths} महीने)` : '';
    return (
      `कृपया विवरण की पुष्टि करें। ` +
      `नाम: ${draft.childName}. ` +
      `उम्र: ${draft.ageInputValue} ${ageUnitLabel}${canonicalNote}. ` +
      `वजन: ${draft.weightKg} किलो. ` +
      `लंबाई: ${draft.heightCm} सेंटीमीटर. ` +
      `पुष्टि के लिए हाँ कहें या सुधार के लिए नहीं कहें।`
    );
  }

  const ageUnitLabel =
    draft.ageInputUnit === 'years'
      ? draft.ageInputValue === 1
        ? 'year'
        : 'years'
      : draft.ageInputValue === 1
        ? 'month'
        : 'months';
  const canonicalNote =
    draft.ageInputUnit === 'years' ? ` (${draft.ageMonths} months)` : '';

  return (
    `Please confirm child growth entry. ` +
    `Child name: ${draft.childName}. ` +
    `Age: ${draft.ageInputValue} ${ageUnitLabel}${canonicalNote}. ` +
    `Weight: ${draft.weightKg} kilograms. ` +
    `Height: ${draft.heightCm} centimeters. ` +
    `Say Yes to confirm or No to edit.`
  );
}

/**
 * Selects the best available synthesis voice matching locale (exact tag first, then language prefix).
 */
export function findMatchingSynthesisVoice(
  voices: ReadonlyArray<SpeechSynthesisVoiceLike>,
  targetLocale: VoiceLocaleCode
): SpeechSynthesisVoiceLike | null {
  const lowerLocale = targetLocale.toLowerCase();
  const baseLang = lowerLocale.split('-')[0];

  const exact = voices.find((voice) => voice.lang.toLowerCase() === lowerLocale);
  if (exact) {
    return exact;
  }

  const regional = voices.find((voice) =>
    voice.lang.toLowerCase().startsWith(`${baseLang}-`)
  );
  if (regional) {
    return regional;
  }

  return voices.find((voice) => voice.lang.toLowerCase() === baseLang) ?? null;
}

function resolveSpeechEnvironment(env?: SpeechSynthesisEnvironment): SpeechSynthesisEnvironment {
  if (env) {
    return env;
  }
  const win = (globalThis as { window?: SpeechSynthesisEnvironment }).window;
  return win ?? {};
}

function safeGetVoices(synth: SpeechSynthesisLike): SpeechSynthesisVoiceLike[] {
  try {
    return typeof synth.getVoices === 'function' ? synth.getVoices() : [];
  } catch {
    return [];
  }
}

/**
 * Speaks the read-back summary via Web Speech Synthesis with missing-voice fallback,
 * adaptive watchdog timeout, 350ms post-TTS echo cooldown, and clean cancellation.
 */
export function startReadbackSession(
  text: string,
  language: AppLanguage,
  onComplete: (details: ReadbackCompletionDetails) => void,
  options: ReadbackSessionOptions = {}
): ReadbackSessionHandle {
  const cooldownMs = options.cooldownMs ?? DEFAULT_READBACK_COOLDOWN_MS;
  const watchdogMs = options.watchdogMs ?? computeReadbackWatchdogMs(text);
  const targetLocale = getVoiceLocale(language);
  const localeLabel = VOICE_LOCALE_LABELS[language];
  const resolvedEnv = resolveSpeechEnvironment(options.env);
  const synth = resolvedEnv.speechSynthesis;
  const UtteranceCtor = resolvedEnv.SpeechSynthesisUtterance;

  let disposed = false;
  let activeUtterance: SpeechSynthesisUtteranceLike | null = null;
  let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  let cooldownTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimers = () => {
    if (watchdogTimer !== null) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
    if (cooldownTimer !== null) {
      clearTimeout(cooldownTimer);
      cooldownTimer = null;
    }
  };

  const cleanupUtterance = (utterance: SpeechSynthesisUtteranceLike | null) => {
    if (!utterance) {
      return;
    }
    utterance.onend = null;
    utterance.onerror = null;
  };

  const finalize = (details: ReadbackCompletionDetails, withCooldown: boolean) => {
    if (disposed) {
      return;
    }
    clearTimers();
    cleanupUtterance(activeUtterance);
    activeUtterance = null;

    if (!withCooldown || cooldownMs <= 0) {
      disposed = true;
      onComplete(details);
      return;
    }

    cooldownTimer = setTimeout(() => {
      cooldownTimer = null;
      if (disposed) {
        return;
      }
      disposed = true;
      onComplete(details);
    }, cooldownMs);
  };

  if (!synth || typeof synth.speak !== 'function' || !UtteranceCtor) {
    finalize(
      {
        outcome: 'fallback_unsupported',
        spoken: false,
        reason:
          'Browser speech synthesis is unavailable here. Review the summary card below and use Confirm / Edit buttons (or tap Start Voice Confirmation).',
        voiceLangUsed: null
      },
      false
    );
    return { cancel: () => undefined };
  }

  const voices = safeGetVoices(synth);
  const matchedVoice = findMatchingSynthesisVoice(voices, targetLocale);

  // SPEC.md 4.5: Handle missing te-IN / hi-IN OS voice packs immediately without blocking
  if (voices.length > 0 && !matchedVoice) {
    finalize(
      {
        outcome: 'fallback_missing_voice',
        spoken: false,
        reason: `No browser TTS voice pack is installed for ${localeLabel}. Review the on-screen read-back summary and confirm or edit below.`,
        voiceLangUsed: null
      },
      false
    );
    return { cancel: () => undefined };
  }

  try {
    if (typeof synth.cancel === 'function') {
      synth.cancel();
    }
    const utterance = new UtteranceCtor(text);
    utterance.text = text;
    utterance.lang = targetLocale;
    utterance.voice = matchedVoice;
    utterance.rate = 0.95;
    utterance.pitch = 1;
    activeUtterance = utterance;

    utterance.onend = () => {
      if (disposed) {
        return;
      }
      finalize(
        {
          outcome: 'completed',
          spoken: true,
          reason: null,
          voiceLangUsed: targetLocale
        },
        true
      );
    };

    utterance.onerror = () => {
      if (disposed) {
        return;
      }
      finalize(
        {
          outcome: 'fallback_error',
          spoken: false,
          reason: `Spoken read-back could not play in ${localeLabel}. Review the displayed summary and confirm or edit below.`,
          voiceLangUsed: null
        },
        false
      );
    };

    watchdogTimer = setTimeout(() => {
      watchdogTimer = null;
      if (disposed) {
        return;
      }
      try {
        synth.cancel();
      } catch {
        // Best-effort cancel when TTS stalls on Chrome
      }
      finalize(
        {
          outcome: 'fallback_timeout',
          spoken: false,
          reason: `Spoken read-back timed out before finishing in ${localeLabel}. Review the displayed summary and confirm or edit below.`,
          voiceLangUsed: targetLocale
        },
        true
      );
    }, watchdogMs);

    synth.speak(utterance);
  } catch {
    finalize(
      {
        outcome: 'fallback_error',
        spoken: false,
        reason: `Spoken read-back failed to start for ${localeLabel}. Review the displayed summary and confirm or edit below.`,
        voiceLangUsed: null
      },
      false
    );
  }

  return {
    cancel: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      clearTimers();
      cleanupUtterance(activeUtterance);
      activeUtterance = null;
      try {
        synth.cancel();
      } catch {
        // Safe best-effort cancel on unmount/edit/skip/reject
      }
    }
  };
}
