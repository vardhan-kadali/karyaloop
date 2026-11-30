import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseGrowthTranscript } from '../src/parser/extractFields';
import {
  createInitialWorkflowState,
  entryPipelineReducer
} from '../src/state/entryPipeline';
import type { VoiceCaptureStatus } from '../src/types/growth';
import { SAMPLE_VOICE_CLIPS } from '../src/voice/sampleClips';
import {
  DEFAULT_RESTART_DELAY_MS,
  detectVoiceSupport,
  getVoiceLocale,
  mapSpeechError,
  mergeSpokenTranscript,
  SpeechResultTracker,
  startSpeechSession,
  type VoiceErrorDetails
} from '../src/voice/speechController';
import type {
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionEventLike,
  SpeechRecognitionLike,
  SpeechRecognitionResultLike
} from '../src/voice/speechTypes';

const DRAFT_1 = '11111111-1111-4111-8111-111111111111';

class MockSpeechRecognition implements SpeechRecognitionLike {
  static instances: MockSpeechRecognition[] = [];
  static lastInstance: MockSpeechRecognition | null = null;
  static startError: Error | null = null;
  static nextStartErrors: Array<Error | null> = [];

  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null = null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null = null;

  startCount = 0;
  stopCount = 0;
  abortCount = 0;

  constructor() {
    MockSpeechRecognition.lastInstance = this;
    MockSpeechRecognition.instances.push(this);
  }

  static reset(): void {
    MockSpeechRecognition.instances = [];
    MockSpeechRecognition.lastInstance = null;
    MockSpeechRecognition.startError = null;
    MockSpeechRecognition.nextStartErrors = [];
  }

  start(): void {
    this.startCount += 1;
    const queued = MockSpeechRecognition.nextStartErrors.shift();
    if (queued) {
      throw queued;
    }
    if (MockSpeechRecognition.startError) {
      throw MockSpeechRecognition.startError;
    }
  }

  stop(): void {
    this.stopCount += 1;
  }

  abort(): void {
    this.abortCount += 1;
  }
}

function makeSpeechResult(transcript: string, isFinal: boolean): SpeechRecognitionResultLike {
  const alt = { transcript, confidence: isFinal ? 0.92 : 0.6 };
  return {
    isFinal,
    length: 1,
    item: () => alt,
    0: alt
  };
}

function makeSpeechEvent(
  resultIndex: number,
  items: Array<[string, boolean]>
): SpeechRecognitionEventLike {
  const results = items.map(([text, isFinal]) => makeSpeechResult(text, isFinal));
  return {
    resultIndex,
    results: Object.assign(results, {
      item: (idx: number) => results[idx]
    })
  };
}

describe('M3 Browser Voice Feature Detection & Language Locales', () => {
  it('1. maps te, hi, and en languages to te-IN, hi-IN, and en-IN', () => {
    expect(getVoiceLocale('te')).toBe('te-IN');
    expect(getVoiceLocale('hi')).toBe('hi-IN');
    expect(getVoiceLocale('en')).toBe('en-IN');
  });

  it('2. detects standard SpeechRecognition and prefixed webkitSpeechRecognition', () => {
    MockSpeechRecognition.reset();
    const std = detectVoiceSupport({
      SpeechRecognition: MockSpeechRecognition,
      isSecureContext: true,
      navigator: { onLine: true }
    });
    expect(std.supported).toBe(true);
    expect(std.constructor).toBe(MockSpeechRecognition);

    const webkit = detectVoiceSupport({
      webkitSpeechRecognition: MockSpeechRecognition,
      isSecureContext: true,
      navigator: { onLine: false }
    });
    expect(webkit.supported).toBe(true);
    expect(webkit.navigatorOnlineHint).toBe(false);
    expect(webkit.reason).toBeNull();
  });

  it('3. detects unsupported browsers and insecure contexts cleanly with fallback guidance', () => {
    const unsupported = detectVoiceSupport({
      isSecureContext: true,
      navigator: { onLine: true }
    });
    expect(unsupported.supported).toBe(false);
    expect(unsupported.constructor).toBeNull();
    expect(unsupported.reason).toContain('typed entry');

    const insecure = detectVoiceSupport({
      SpeechRecognition: MockSpeechRecognition,
      isSecureContext: false
    });
    expect(insecure.supported).toBe(false);
    expect(insecure.isSecureContext).toBe(false);
    expect(insecure.reason).toContain('secure context');
  });
});

describe('M3 Error Mapping, Permissions & Recognition Lifecycle', () => {
  it('4. maps permission denial, network errors, missing mic, no-speech, and aborted safely', () => {
    const denied = mapSpeechError({ error: 'not-allowed' });
    expect(denied.code).toBe('PERMISSION_DENIED');
    expect(denied.status).toBe('permission_denied');
    expect(denied.ignored).toBe(false);

    const svcDenied = mapSpeechError({ error: 'service-not-allowed' });
    expect(svcDenied.status).toBe('permission_denied');

    const network = mapSpeechError({ error: 'network' });
    expect(network.code).toBe('NETWORK_ERROR');
    expect(network.message).toContain('online speech service');

    const noMic = mapSpeechError({ error: 'audio-capture' });
    expect(noMic.code).toBe('AUDIO_CAPTURE');

    const noSpeech = mapSpeechError({ error: 'no-speech' });
    expect(noSpeech.code).toBe('NO_SPEECH');

    const aborted = mapSpeechError({ error: 'aborted' });
    expect(aborted.ignored).toBe(true);
  });

  it('5. configures continuous=true, manages start -> listening -> interim -> final -> stop -> idle', () => {
    MockSpeechRecognition.reset();
    const statuses: VoiceCaptureStatus[] = [];
    const interims: string[] = [];
    const finals: string[] = [];
    const errors: VoiceErrorDetails[] = [];

    const handle = startSpeechSession(MockSpeechRecognition, 'te', {
      onStatusChange: (s) => statuses.push(s),
      onInterimTranscript: (t) => interims.push(t),
      onFinalTranscript: (t) => finals.push(t),
      onError: (e) => errors.push(e)
    });

    const rec = MockSpeechRecognition.lastInstance!;
    expect(rec.lang).toBe('te-IN');
    expect(rec.interimResults).toBe(true);
    expect(rec.continuous).toBe(true);
    expect(statuses).toEqual(['starting']);

    rec.onstart?.();
    expect(statuses).toEqual(['starting', 'listening']);

    rec.onresult?.(makeSpeechEvent(0, [['Demo Ananya', false]]));
    expect(interims.at(-1)).toBe('Demo Ananya');
    expect(finals).toEqual([]);

    rec.onresult?.(makeSpeechEvent(0, [['Demo Ananya two years', true]]));
    expect(finals).toEqual(['Demo Ananya two years']);

    handle.stop();
    expect(rec.stopCount).toBe(1);
    expect(statuses.at(-1)).toBe('stopping');

    rec.onend?.();
    expect(statuses.at(-1)).toBe('idle');
    expect(errors).toEqual([]);
  });

  it('6. handles synchronous NotAllowedError and terminal network error without restarting or returning to Ready', () => {
    vi.useFakeTimers();
    MockSpeechRecognition.reset();
    const err = new Error('Permission blocked');
    err.name = 'NotAllowedError';
    MockSpeechRecognition.startError = err;

    const statuses: VoiceCaptureStatus[] = [];
    const errors: VoiceErrorDetails[] = [];

    startSpeechSession(MockSpeechRecognition, 'hi', {
      onStatusChange: (s) => statuses.push(s),
      onInterimTranscript: () => undefined,
      onFinalTranscript: () => undefined,
      onError: (e) => errors.push(e)
    });
    expect(errors).toHaveLength(1);
    expect(errors[0].status).toBe('permission_denied');
    vi.advanceTimersByTime(500);
    expect(MockSpeechRecognition.instances).toHaveLength(1);

    // Recover after user grants permission, then hit async network error
    MockSpeechRecognition.startError = null;
    startSpeechSession(MockSpeechRecognition, 'hi', {
      onStatusChange: (s) => statuses.push(s),
      onInterimTranscript: () => undefined,
      onFinalTranscript: () => undefined,
      onError: (e) => errors.push(e)
    });
    const rec = MockSpeechRecognition.lastInstance!;
    expect(rec.lang).toBe('hi-IN');

    rec.onstart?.();
    rec.onerror?.({ error: 'network' });
    rec.onend?.();
    vi.advanceTimersByTime(500);

    // Must not restart or revert status back to idle after terminal error
    expect(MockSpeechRecognition.instances).toHaveLength(2);
    expect(statuses.at(-1)).toBe('listening');
    expect(errors.at(-1)?.code).toBe('NETWORK_ERROR');

    vi.useRealTimers();
  });

  it('7. triggers stopping watchdog if browser hangs onend and suppresses late callbacks after manual stop or abort', () => {
    vi.useFakeTimers();
    MockSpeechRecognition.reset();

    const statuses: VoiceCaptureStatus[] = [];
    const finals: string[] = [];
    const errors: VoiceErrorDetails[] = [];

    const handle = startSpeechSession(
      MockSpeechRecognition,
      'en',
      {
        onStatusChange: (s) => statuses.push(s),
        onInterimTranscript: () => undefined,
        onFinalTranscript: (f) => finals.push(f),
        onError: (e) => errors.push(e)
      },
      1500
    );
    const rec = MockSpeechRecognition.lastInstance!;
    rec.onstart?.();
    handle.stop();
    expect(statuses.at(-1)).toBe('stopping');

    vi.advanceTimersByTime(1500);
    expect(statuses.at(-1)).toBe('idle');
    expect(rec.abortCount).toBe(1);

    // Late callbacks after manual stop / watchdog must be ignored completely
    rec.onresult?.(makeSpeechEvent(0, [['late ghost after stop', true]]));
    rec.onerror?.({ error: 'network' });
    rec.onend?.();
    expect(finals).toEqual([]);
    expect(errors).toEqual([]);
    expect(statuses.at(-1)).toBe('idle');

    // Subsequent session aborted cleanly ignores late events
    const h2 = startSpeechSession(MockSpeechRecognition, 'en', {
      onStatusChange: (s) => statuses.push(s),
      onInterimTranscript: () => undefined,
      onFinalTranscript: (f) => finals.push(f),
      onError: () => undefined
    });
    const rec2 = MockSpeechRecognition.lastInstance!;
    h2.abort();
    expect(rec2.abortCount).toBe(1);
    rec2.onresult?.(makeSpeechEvent(0, [['late ghost text', true]]));
    expect(finals).toEqual([]);

    vi.useRealTimers();
  });

  it('8. automatically restarts after unexpected onend (150ms), keeps Listening status, preserves chunks, and prevents duplicate replay', () => {
    vi.useFakeTimers();
    MockSpeechRecognition.reset();

    const statuses: VoiceCaptureStatus[] = [];
    const finals: string[] = [];
    const interims: string[] = [];
    const errors: VoiceErrorDetails[] = [];

    let state = createInitialWorkflowState(DRAFT_1);
    state = entryPipelineReducer(state, {
      type: 'UPDATE_TRANSCRIPT',
      rawTranscript: 'child name'
    });

    const handle = startSpeechSession(MockSpeechRecognition, 'en', {
      onStatusChange: (s) => statuses.push(s),
      onInterimTranscript: (i) => interims.push(i),
      onFinalTranscript: (chunk) => {
        finals.push(chunk);
        state = entryPipelineReducer(state, {
          type: 'APPLY_VOICE_TRANSCRIPT',
          spokenTranscript: chunk
        });
      },
      onError: (e) => errors.push(e)
    });

    const rec1 = MockSpeechRecognition.instances[0];
    rec1.onstart?.();
    rec1.onresult?.(makeSpeechEvent(0, [['Sita', true]]));
    rec1.onresult?.(makeSpeechEvent(1, [['two', false]]));

    // Unexpected onend mid-dictation must NOT revert UI to idle/Ready
    rec1.onend?.();
    expect(statuses).toEqual(['starting', 'listening']);
    expect(interims.at(-1)).toBe('');
    expect(MockSpeechRecognition.instances).toHaveLength(1);

    // After 150ms delay, second attempt starts automatically while staying in listening
    vi.advanceTimersByTime(DEFAULT_RESTART_DELAY_MS);
    expect(MockSpeechRecognition.instances).toHaveLength(2);
    const rec2 = MockSpeechRecognition.instances[1];
    expect(rec2.continuous).toBe(true);
    expect(statuses).toEqual(['starting', 'listening']);

    rec2.onstart?.();
    // Status still never flashed back to Ready or starting
    expect(statuses).toEqual(['starting', 'listening']);

    // Cumulative replay of "Sita" + new "2 years 13.8 kg 84.5 cm" strips only the replayed prefix
    rec2.onresult?.(makeSpeechEvent(0, [['Sita 2 years 13.8 kg 84.5 cm', true]]));
    expect(finals).toEqual(['Sita', '2 years 13.8 kg 84.5 cm']);
    expect(state.rawTranscript).toBe('child name Sita 2 years 13.8 kg 84.5 cm');
    expect(state.status).toBe('needs_review');
    expect(state.validatedDraft).toBeNull();
    expect(state.formValues).toEqual({
      childName: 'Sita',
      ageInputValue: '2',
      ageInputUnit: 'years',
      weightKg: '13.8',
      heightCm: '84.5'
    });

    handle.stop();
    rec2.onend?.();
    expect(statuses.at(-1)).toBe('idle');
    expect(errors).toEqual([]);

    vi.useRealTimers();
  });

  it('9. cancels pending restart immediately on Stop Mic or Abort during the 150ms restart gap', () => {
    vi.useFakeTimers();
    MockSpeechRecognition.reset();

    const statuses1: VoiceCaptureStatus[] = [];
    const h1 = startSpeechSession(MockSpeechRecognition, 'te', {
      onStatusChange: (s) => statuses1.push(s),
      onInterimTranscript: () => undefined,
      onFinalTranscript: () => undefined,
      onError: () => undefined
    });
    const rec1 = MockSpeechRecognition.instances[0];
    rec1.onstart?.();
    rec1.onend?.(); // Schedules 150ms restart

    // User clicks Stop Mic during 150ms restart delay -> resolves straight to idle, never spawns rec2
    vi.advanceTimersByTime(50);
    h1.stop();
    expect(statuses1.at(-1)).toBe('idle');
    vi.advanceTimersByTime(500);
    expect(MockSpeechRecognition.instances).toHaveLength(1);

    // Same for abort()/unmount during 150ms restart delay
    MockSpeechRecognition.reset();
    const statuses2: VoiceCaptureStatus[] = [];
    const h2 = startSpeechSession(MockSpeechRecognition, 'hi', {
      onStatusChange: (s) => statuses2.push(s),
      onInterimTranscript: () => undefined,
      onFinalTranscript: () => undefined,
      onError: () => undefined
    });
    MockSpeechRecognition.instances[0].onstart?.();
    MockSpeechRecognition.instances[0].onend?.();

    vi.advanceTimersByTime(50);
    h2.abort();
    vi.advanceTimersByTime(500);
    expect(MockSpeechRecognition.instances).toHaveLength(1);
    expect(statuses2).toEqual(['starting', 'listening']);

    vi.useRealTimers();
  });

  it('10. treats recoverable no-speech up to bound then activates circuit breaker with clear recovery message', () => {
    vi.useFakeTimers();
    MockSpeechRecognition.reset();

    const statuses: VoiceCaptureStatus[] = [];
    const errors: VoiceErrorDetails[] = [];
    const finals: string[] = [];

    startSpeechSession(
      MockSpeechRecognition,
      'en',
      {
        onStatusChange: (s) => statuses.push(s),
        onInterimTranscript: () => undefined,
        onFinalTranscript: (f) => finals.push(f),
        onError: (e) => errors.push(e)
      },
      { restartDelayMs: 150, maxConsecutiveEmptyRestarts: 3 }
    );

    // Attempt 1: recoverable no-speech triggers restart #1
    const r1 = MockSpeechRecognition.instances[0];
    r1.onstart?.();
    r1.onerror?.({ error: 'no-speech' });
    r1.onend?.();
    expect(errors).toEqual([]);
    expect(statuses).toEqual(['starting', 'listening']);

    vi.advanceTimersByTime(150);
    expect(MockSpeechRecognition.instances).toHaveLength(2);

    // Attempt 2: user speaks cleanly -> consecutive counter resets to 0
    const r2 = MockSpeechRecognition.instances[1];
    r2.onstart?.();
    r2.onresult?.(makeSpeechEvent(0, [['Demo Sita', true]]));
    r2.onend?.();
    expect(finals).toEqual(['Demo Sita']);

    vi.advanceTimersByTime(150);
    expect(MockSpeechRecognition.instances).toHaveLength(3);

    // Attempts 3, 4, 5: 3 consecutive empty no-speech timeouts activate circuit breaker
    for (let idx = 2; idx < 5; idx += 1) {
      const rx = MockSpeechRecognition.instances[idx];
      rx.onstart?.();
      rx.onerror?.({ error: 'no-speech' });
      rx.onend?.();
      if (idx < 4) {
        vi.advanceTimersByTime(150);
      }
    }

    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe('NO_SPEECH');
    expect(errors[0].status).toBe('error');
    expect(errors[0].message).toContain('Start Mic');

    // No further infinite restarts scheduled
    vi.advanceTimersByTime(1000);
    expect(MockSpeechRecognition.instances).toHaveLength(5);

    vi.useRealTimers();
  });

  it('11. never restarts after non-recoverable permission or audio-capture terminal errors', () => {
    vi.useFakeTimers();
    MockSpeechRecognition.reset();

    const errors: VoiceErrorDetails[] = [];
    startSpeechSession(MockSpeechRecognition, 'en', {
      onStatusChange: () => undefined,
      onInterimTranscript: () => undefined,
      onFinalTranscript: () => undefined,
      onError: (e) => errors.push(e)
    });

    const r1 = MockSpeechRecognition.instances[0];
    r1.onstart?.();
    r1.onerror?.({ error: 'audio-capture' });
    r1.onend?.();

    vi.advanceTimersByTime(500);
    expect(MockSpeechRecognition.instances).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe('AUDIO_CAPTURE');

    vi.useRealTimers();
  });
});

describe('M3 Dictation Merge, Duplicate Prevention & Automatic Parsing', () => {
  it('12. appends voice transcripts with single space, preserves existing text/legitimate words, and prevents duplicates', () => {
    expect(mergeSpokenTranscript('', 'Demo Sita')).toBe('Demo Sita');
    expect(mergeSpokenTranscript('Demo Sita', '2 years 13.8 kg')).toBe(
      'Demo Sita 2 years 13.8 kg'
    );
    // Exact duplicate prevented
    expect(
      mergeSpokenTranscript('Demo Sita 2 years 13.8 kg', '2 years 13.8 kg')
    ).toBe('Demo Sita 2 years 13.8 kg');
    // Cumulative replay prefix deduplicated
    expect(
      mergeSpokenTranscript('Demo Sita 2 years', 'Demo Sita 2 years 13.8 kg 84.5 cm')
    ).toBe('Demo Sita 2 years 13.8 kg 84.5 cm');
    // Legitimate single token overlap across phrases is preserved
    expect(mergeSpokenTranscript('Raju 12', '12 kg')).toBe('Raju 12 12 kg');
    expect(mergeSpokenTranscript('Demo Sita', '   ')).toBe('Demo Sita');
  });

  it('13. SpeechResultTracker deduplicates repeated/cumulative session SpeechRecognitionResultList events', () => {
    const tracker = new SpeechResultTracker();
    const step1 = tracker.processEvent(makeSpeechEvent(0, [['Demo Sita', true]]));
    expect(step1.finalDelta).toBe('Demo Sita');

    const step2 = tracker.processEvent(
      makeSpeechEvent(0, [
        ['Demo Sita', true],
        ['Demo Sita 2 years', true]
      ])
    );
    expect(step2.finalDelta).toBe('2 years');

    const step3 = tracker.processEvent(
      makeSpeechEvent(2, [['Demo Sita', true], ['2 years', true], ['2 years', true]])
    );
    expect(step3.finalDelta).toBe('');
  });

  it('14. automatically parses combined typed + voice transcript into needs_review without confirming/saving', () => {
    let state = createInitialWorkflowState(DRAFT_1);
    state = entryPipelineReducer(state, {
      type: 'UPDATE_TRANSCRIPT',
      rawTranscript: 'child name Sita'
    });
    state = entryPipelineReducer(state, {
      type: 'APPLY_VOICE_TRANSCRIPT',
      spokenTranscript: 'age 2 years 13.8 kg 84.5 cm'
    });

    expect(state.inputMode).toBe('voice');
    expect(state.rawTranscript).toBe('child name Sita age 2 years 13.8 kg 84.5 cm');
    expect(state.status).toBe('needs_review');
    expect(state.validatedDraft).toBeNull();
    expect(state.formValues).toEqual({
      childName: 'Sita',
      ageInputValue: '2',
      ageInputUnit: 'years',
      weightKg: '13.8',
      heightCm: '84.5'
    });
    expect(state.parsedResult?.confidence).toBe('high');

    // Replaying duplicate voice result does not duplicate transcript or auto-confirm
    state = entryPipelineReducer(state, {
      type: 'APPLY_VOICE_TRANSCRIPT',
      spokenTranscript: 'age 2 years 13.8 kg 84.5 cm'
    });
    expect(state.rawTranscript).toBe('child name Sita age 2 years 13.8 kg 84.5 cm');
    expect(state.status).toBe('needs_review');
    expect(state.validatedDraft).toBeNull();
  });

  it('15. preserves manually edited form values when spoken transcript conflicts', () => {
    let state = createInitialWorkflowState(DRAFT_1);
    state = entryPipelineReducer(state, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '14.5'
    });
    state = entryPipelineReducer(state, {
      type: 'APPLY_VOICE_TRANSCRIPT',
      spokenTranscript: 'child name Sita age 2 years 13.8 kg 84.5 cm'
    });

    expect(state.status).toBe('needs_review');
    expect(state.validatedDraft).toBeNull();
    expect(state.formValues.weightKg).toBe('14.5');
    expect(state.formValues.childName).toBe('Sita');
    expect(state.extractionConflicts.length).toBe(1);
    expect(state.parsedResult?.confidence).toBe('partial');
  });
});

describe('M3 Offline Sample Clips & Typed Fallback Continuity', () => {
  it('16. provides valid <100KB WAV assets on disk and high-confidence M2 parses for te, hi, and en', () => {
    expect(SAMPLE_VOICE_CLIPS.map((c) => c.language)).toEqual(['te', 'hi', 'en']);

    for (const clip of SAMPLE_VOICE_CLIPS) {
      const diskPath = path.resolve(process.cwd(), 'public', clip.audioUrl.replace(/^\//, ''));
      const stats = fs.statSync(diskPath);
      expect(stats.size).toBeGreaterThan(1000);
      expect(stats.size).toBeLessThan(102400);

      const header = fs.readFileSync(diskPath).subarray(0, 12);
      expect(header.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(header.subarray(8, 12).toString('ascii')).toBe('WAVE');

      const parsed = parseGrowthTranscript(clip.transcript, clip.language);
      expect(parsed.confidence, `Sample clip ${clip.id} should parse cleanly`).toBe('high');
      expect(parsed.missingFields).toEqual([]);
      expect(parsed.unassignedNumbers).toEqual([]);
    }
  });

  it('17. APPLY_SAMPLE_CLIP sets sample_clip inputMode, parses offline into needs_review, and typed fallback persists', () => {
    const teClip = SAMPLE_VOICE_CLIPS.find((c) => c.language === 'te')!;
    let state = createInitialWorkflowState(DRAFT_1);

    state = entryPipelineReducer(state, {
      type: 'APPLY_SAMPLE_CLIP',
      transcript: teClip.transcript,
      language: teClip.language
    });

    expect(state.inputMode).toBe('sample_clip');
    expect(state.language).toBe('te');
    expect(state.status).toBe('needs_review');
    expect(state.validatedDraft).toBeNull();
    expect(state.formValues).toEqual({
      childName: 'Demo Ananya',
      ageInputValue: '3',
      ageInputUnit: 'years',
      weightKg: '11.5',
      heightCm: '120'
    });

    // Switching back to typed fallback works continuously without mic dependency
    state = entryPipelineReducer(state, {
      type: 'UPDATE_TRANSCRIPT',
      rawTranscript: 'Demo Aarav, 18 months, 10.5 kg, 80 cm'
    });
    expect(state.inputMode).toBe('typed');
    state = entryPipelineReducer(state, { type: 'EXTRACT_TRANSCRIPT' });
    expect(state.formValues.childName).toBe('Demo Aarav');
    expect(state.status).toBe('needs_review');
  });
});
