import { describe, expect, it, vi } from 'vitest';
import { matchConfirmationKeyword } from '../src/parser/confirmationMatcher';
import {
  createInitialWorkflowState,
  entryPipelineReducer,
  runWithExclusiveLock
} from '../src/state/entryPipeline';
import type { ValidatedGrowthDraft } from '../src/types/growth';
import { startSpeechSession } from '../src/voice/speechController';
import {
  buildReadbackSummary,
  computeReadbackWatchdogMs,
  DEFAULT_READBACK_COOLDOWN_MS,
  MIN_READBACK_WATCHDOG_MS,
  type ReadbackCompletionDetails,
  requestDictationAbort,
  type SpeechSynthesisLike,
  type SpeechSynthesisUtteranceLike,
  type SpeechSynthesisVoiceLike,
  startReadbackSession,
  subscribeDictationAbort
} from '../src/voice/speechSynthesis';
import type {
  SpeechRecognitionErrorEventLike,
  SpeechRecognitionEventLike,
  SpeechRecognitionLike,
  SpeechRecognitionResultLike
} from '../src/voice/speechTypes';

const DRAFT_ID_1 = '11111111-1111-4111-8111-111111111111';
const DRAFT_ID_2 = '22222222-2222-4222-8222-222222222222';
const ISO_TS_1 = '2026-11-28T18:00:00.000Z';
const ISO_TS_2 = '2026-11-28T18:01:00.000Z';

const SAMPLE_DRAFT_EN: ValidatedGrowthDraft = {
  id: DRAFT_ID_1,
  childName: 'Demo Aarav',
  ageMonths: 24,
  ageInputValue: 2,
  ageInputUnit: 'years',
  weightKg: 12.5,
  heightCm: 88,
  language: 'en',
  inputMode: 'typed',
  rawTranscript: 'Demo Aarav 2 years 12.5 kg 88 cm',
  isDemoData: true,
  confirmed: false,
  saved: false
};

class MockUtterance implements SpeechSynthesisUtteranceLike {
  static lastInstance: MockUtterance | null = null;

  text: string;
  lang = '';
  voice: SpeechSynthesisVoiceLike | null = null;
  rate = 1;
  pitch = 1;
  onend: (() => void) | null = null;
  onerror: ((event?: { error?: string }) => void) | null = null;

  constructor(text = '') {
    this.text = text;
    MockUtterance.lastInstance = this;
  }
}

class MockSpeechSynthesis implements SpeechSynthesisLike {
  voices: SpeechSynthesisVoiceLike[];
  spokenUtterances: SpeechSynthesisUtteranceLike[] = [];
  cancelCount = 0;
  speakError: Error | null = null;
  events: string[] = [];

  constructor(voices: SpeechSynthesisVoiceLike[] = []) {
    this.voices = voices;
  }

  getVoices(): SpeechSynthesisVoiceLike[] {
    return this.voices;
  }

  speak(utterance: SpeechSynthesisUtteranceLike): void {
    this.events.push('tts:speak');
    if (this.speakError) {
      throw this.speakError;
    }
    this.spokenUtterances.push(utterance);
  }

  cancel(): void {
    this.cancelCount += 1;
  }
}

class MockConfirmSpeechRecognition implements SpeechRecognitionLike {
  static instances: MockConfirmSpeechRecognition[] = [];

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
    MockConfirmSpeechRecognition.instances.push(this);
  }

  static reset(): void {
    MockConfirmSpeechRecognition.instances = [];
  }

  start(): void {
    this.startCount += 1;
  }

  stop(): void {
    this.stopCount += 1;
  }

  abort(): void {
    this.abortCount += 1;
  }
}

function makeSpeechResult(transcript: string, isFinal: boolean): SpeechRecognitionResultLike {
  const alt = { transcript, confidence: isFinal ? 0.95 : 0.6 };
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

function stageValidDraft(language: 'en' | 'te' | 'hi' = 'en') {
  let state = createInitialWorkflowState(DRAFT_ID_1, language);
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'childName',
    value: 'Demo Ananya'
  });
  state = entryPipelineReducer(state, { type: 'UPDATE_AGE_UNIT', ageInputUnit: 'years' });
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'ageInputValue',
    value: '3'
  });
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'weightKg',
    value: '11.5'
  });
  state = entryPipelineReducer(state, {
    type: 'UPDATE_FIELD',
    field: 'heightCm',
    value: '120'
  });
  state = entryPipelineReducer(state, { type: 'VALIDATE_AND_STAGE_REVIEW' });
  return state;
}

describe('M4 Strict Whole-Utterance Confirmation Keyword Matcher', () => {
  it('1. matches English, Telugu (Latin & Unicode), and Hindi (Latin & Devanagari) confirm words strictly', () => {
    const positiveCases: Array<[string, string, 'en' | 'te' | 'hi']> = [
      ['Yes', 'Yes', 'en'],
      ['  yes! ', 'Yes', 'en'],
      ['yeah.', 'Yeah', 'en'],
      ['YEP', 'Yep', 'en'],
      ['confirm', 'Confirm', 'en'],
      ['ok', 'OK', 'en'],
      ['Okay?', 'Okay', 'en'],
      ['save', 'Save', 'en'],
      ['Avunu', 'Avunu', 'te'],
      ['avnu!', 'Avnu', 'te'],
      ['aunu', 'Aunu', 'te'],
      ['అవును!', 'అవును', 'te'],
      ['Haan', 'Haan', 'hi'],
      ['ha', 'Ha', 'hi'],
      ['han', 'Han', 'hi'],
      ['  Ji   Haan. ', 'Ji haan', 'hi'],
      ['हाँ।', 'हाँ', 'hi'],
      ['हां', 'हां', 'hi'],
      ['जी हाँ!', 'जी हाँ', 'hi']
    ];

    for (const [input, expectedKeyword, expectedLang] of positiveCases) {
      const res = matchConfirmationKeyword(input);
      expect(res.intent, `Expected "${input}" to confirm`).toBe('confirm');
      expect(res.matchedKeyword).toBe(expectedKeyword);
      expect(res.matchedLanguage).toBe(expectedLang);
    }
  });

  it('2. matches English, Telugu, and Hindi reject words strictly', () => {
    const rejectCases: Array<[string, string, 'en' | 'te' | 'hi']> = [
      ['No', 'No', 'en'],
      ['nope.', 'Nope', 'en'],
      ['cancel', 'Cancel', 'en'],
      ['wrong', 'Wrong', 'en'],
      ['edit!', 'Edit', 'en'],
      ['retry', 'Retry', 'en'],
      ['Kaadu', 'Kaadu', 'te'],
      ['kadu', 'Kadu', 'te'],
      ['kadhu', 'Kadhu', 'te'],
      ['కాదు.', 'కాదు', 'te'],
      ['Nahi', 'Nahi', 'hi'],
      ['nahin', 'Nahin', 'hi'],
      ['na', 'Na', 'hi'],
      ['नहीं।', 'नहीं', 'hi'],
      ['नही', 'नही', 'hi']
    ];

    for (const [input, expectedKeyword, expectedLang] of rejectCases) {
      const res = matchConfirmationKeyword(input);
      expect(res.intent, `Expected "${input}" to reject`).toBe('reject');
      expect(res.matchedKeyword).toBe(expectedKeyword);
      expect(res.matchedLanguage).toBe(expectedLang);
    }
  });

  it('3. rejects longer sentences, contradictory, negated, unrelated, and empty phrases as unknown', () => {
    const mustBeUnknown = [
      '',
      '   ',
      '...?!',
      'yes please check weight',
      'child name yes',
      'yes save 12 kg',
      'no problem continue',
      'I think haan',
      'avunu make weight 12',
      'please edit height',
      'yes no',
      'avunu kaadu',
      'haan nahi',
      'confirm wrong',
      'not yes',
      'not ok',
      "don't save",
      'never confirm',
      'no yes',
      'child naam Sita',
      'Demo Ananya 3 years 11.5 kg 120 cm',
      'yes yes'
    ];

    for (const phrase of mustBeUnknown) {
      const res = matchConfirmationKeyword(phrase);
      expect(res.intent, `Expected "${phrase}" to stay unknown`).toBe('unknown');
      expect(res.matchedKeyword).toBeNull();
    }
  });
});

describe('M4 Speech Synthesis Read-Back, Fallback, Watchdog & Half-Duplex', () => {
  it('4. formats localized read-back summaries with all four validated fields across en, te, and hi', () => {
    const enText = buildReadbackSummary(SAMPLE_DRAFT_EN);
    expect(enText).toContain('Demo Aarav');
    expect(enText).toContain('2 years');
    expect(enText).toContain('24 months');
    expect(enText).toContain('12.5 kilograms');
    expect(enText).toContain('88 centimeters');

    const teText = buildReadbackSummary({ ...SAMPLE_DRAFT_EN, language: 'te' });
    expect(teText).toContain('Demo Aarav');
    expect(teText).toContain('అవును');
    expect(teText).toContain('కాదు');
    expect(teText).toContain('12.5');
    expect(teText).toContain('88');

    const hiText = buildReadbackSummary({
      ...SAMPLE_DRAFT_EN,
      language: 'hi',
      ageInputValue: 18,
      ageInputUnit: 'months',
      ageMonths: 18
    });
    expect(hiText).toContain('Demo Aarav');
    expect(hiText).toContain('18 महीने');
    expect(hiText).toContain('हाँ');
    expect(hiText).toContain('नहीं');
  });

  it('5. speaks with matching locale voice and waits 350ms cooldown after onend before resolving', () => {
    vi.useFakeTimers();
    const synth = new MockSpeechSynthesis([
      { lang: 'en-US', name: 'US Voice' },
      { lang: 'en-IN', name: 'Microsoft Heera' }
    ]);
    let completed: ReadbackCompletionDetails | null = null;

    startReadbackSession(
      'Demo Aarav readback text',
      'en',
      (res) => {
        completed = res;
      },
      { env: { speechSynthesis: synth, SpeechSynthesisUtterance: MockUtterance } }
    );

    expect(synth.cancelCount).toBe(1);
    expect(synth.spokenUtterances).toHaveLength(1);
    expect(MockUtterance.lastInstance?.lang).toBe('en-IN');
    expect(MockUtterance.lastInstance?.voice?.name).toBe('Microsoft Heera');

    MockUtterance.lastInstance?.onend?.();
    // 350ms acoustic cooldown must complete before callback triggers readiness
    vi.advanceTimersByTime(DEFAULT_READBACK_COOLDOWN_MS - 1);
    expect(completed).toBeNull();

    vi.advanceTimersByTime(1);
    expect(completed).toEqual({
      outcome: 'completed',
      spoken: true,
      reason: null,
      voiceLangUsed: 'en-IN'
    });
    vi.useRealTimers();
  });

  it('6. handles missing speechSynthesis, missing te-IN/hi-IN voice packs, and onerror without blocking', () => {
    let unsupportedResult: ReadbackCompletionDetails | null = null;
    startReadbackSession(
      'Summary',
      'te',
      (res) => {
        unsupportedResult = res;
      },
      { env: {} }
    );
    expect(unsupportedResult).not.toBeNull();
    expect(unsupportedResult!.outcome).toBe('fallback_unsupported');
    expect(unsupportedResult!.spoken).toBe(false);

    const englishOnlySynth = new MockSpeechSynthesis([{ lang: 'en-IN', name: 'Heera' }]);
    let missingVoiceResult: ReadbackCompletionDetails | null = null;
    startReadbackSession(
      'తెలుగు సారాంశం',
      'te',
      (res) => {
        missingVoiceResult = res;
      },
      { env: { speechSynthesis: englishOnlySynth, SpeechSynthesisUtterance: MockUtterance } }
    );
    expect(englishOnlySynth.spokenUtterances).toHaveLength(0);
    expect(missingVoiceResult!.outcome).toBe('fallback_missing_voice');
    expect(missingVoiceResult!.reason).toContain('Telugu');

    const hiSynth = new MockSpeechSynthesis([{ lang: 'hi-IN', name: 'Hindi Voice' }]);
    let errorResult: ReadbackCompletionDetails | null = null;
    startReadbackSession(
      'हिंदी सारांश',
      'hi',
      (res) => {
        errorResult = res;
      },
      { env: { speechSynthesis: hiSynth, SpeechSynthesisUtterance: MockUtterance } }
    );
    MockUtterance.lastInstance?.onerror?.({ error: 'synthesis-failed' });
    expect(errorResult!.outcome).toBe('fallback_error');
    expect(errorResult!.spoken).toBe(false);
  });

  it('7. triggers adaptive watchdog if speechSynthesis stalls and cancel() suppresses late callbacks', () => {
    vi.useFakeTimers();
    expect(computeReadbackWatchdogMs('short')).toBe(MIN_READBACK_WATCHDOG_MS);
    const longText = 'A'.repeat(100);
    expect(computeReadbackWatchdogMs(longText)).toBe(9000);

    const synth = new MockSpeechSynthesis([{ lang: 'en-IN', name: 'Heera' }]);
    let timedOut: ReadbackCompletionDetails | null = null;

    startReadbackSession(
      longText,
      'en',
      (res) => {
        timedOut = res;
      },
      { env: { speechSynthesis: synth, SpeechSynthesisUtterance: MockUtterance } }
    );

    vi.advanceTimersByTime(9000);
    expect(synth.cancelCount).toBe(2);
    expect(timedOut).toBeNull();

    vi.advanceTimersByTime(DEFAULT_READBACK_COOLDOWN_MS);
    expect(timedOut!.outcome).toBe('fallback_timeout');

    // cancel() during cooldown or speaking cancels timers and ignores late onend
    const synth2 = new MockSpeechSynthesis([{ lang: 'en-IN', name: 'Heera' }]);
    const lateCalls: ReadbackCompletionDetails[] = [];
    const handle2 = startReadbackSession(
      'Hello',
      'en',
      (res) => {
        lateCalls.push(res);
      },
      { env: { speechSynthesis: synth2, SpeechSynthesisUtterance: MockUtterance } }
    );
    const utt2 = MockUtterance.lastInstance!;
    handle2.cancel();
    utt2.onend?.();
    vi.advanceTimersByTime(10000);
    expect(lateCalls).toEqual([]);
    expect(synth2.cancelCount).toBe(2);

    vi.useRealTimers();
  });

  it('8. aborts active M3 dictation cleanly before starting TTS read-back (half-duplex ordering)', () => {
    MockConfirmSpeechRecognition.reset();
    const events: string[] = [];

    const dictationHandle = startSpeechSession(MockConfirmSpeechRecognition, 'en', {
      onStatusChange: (status) => events.push(`mic:${status}`),
      onInterimTranscript: () => undefined,
      onFinalTranscript: () => undefined,
      onError: () => undefined
    });
    const unsub = subscribeDictationAbort(() => {
      events.push('abort:dictation');
      dictationHandle.abort();
    });

    const synth = new MockSpeechSynthesis([{ lang: 'en-IN', name: 'Heera' }]);
    requestDictationAbort();
    startReadbackSession(
      'Please confirm',
      'en',
      () => undefined,
      { env: { speechSynthesis: synth, SpeechSynthesisUtterance: MockUtterance } }
    );
    unsub();

    expect(events[0]).toBe('mic:starting');
    expect(events).toContain('abort:dictation');
    expect(MockConfirmSpeechRecognition.instances[0].abortCount).toBe(1);
    expect(synth.events).toEqual(['tts:speak']);
  });
});

describe('M4 Confirmation-Before-Save State Transitions & Duplicate Guards', () => {
  it('9. blocks confirmation before awaiting_confirmation and enforces validate -> speaking_readback -> awaiting_confirmation -> confirmed_unsaved', () => {
    const initial = createInitialWorkflowState(DRAFT_ID_1);
    const prematureFromIdle = entryPipelineReducer(initial, {
      type: 'CONFIRM_DRAFT',
      method: 'button',
      keyword: null,
      confirmedAt: ISO_TS_1
    });
    expect(prematureFromIdle.status).toBe('idle');
    expect(prematureFromIdle.confirmation).toBeNull();

    let state = stageValidDraft('te');
    expect(state.status).toBe('draft_validated_unconfirmed');
    expect(state.validatedDraft?.confirmed).toBe(false);
    expect(state.validatedDraft?.saved).toBe(false);

    // Cannot confirm directly from draft_validated_unconfirmed before read-back
    const skippedReadback = entryPipelineReducer(state, {
      type: 'CONFIRM_DRAFT',
      method: 'button',
      keyword: null,
      confirmedAt: ISO_TS_1
    });
    expect(skippedReadback.status).toBe('draft_validated_unconfirmed');

    state = entryPipelineReducer(state, {
      type: 'START_READBACK',
      readbackText: 'Telugu summary'
    });
    expect(state.status).toBe('speaking_readback');

    // Cannot confirm while read-back is still speaking
    const duringReadback = entryPipelineReducer(state, {
      type: 'CONFIRM_DRAFT',
      method: 'voice',
      keyword: 'Avunu',
      confirmedAt: ISO_TS_1
    });
    expect(duringReadback.status).toBe('speaking_readback');

    state = entryPipelineReducer(state, {
      type: 'COMPLETE_READBACK',
      outcome: 'completed',
      reason: null,
      voiceLangUsed: 'te-IN'
    });
    expect(state.status).toBe('awaiting_confirmation');

    state = entryPipelineReducer(state, {
      type: 'CONFIRM_DRAFT',
      method: 'voice',
      keyword: 'Avunu',
      confirmedAt: ISO_TS_1
    });
    expect(state.status).toBe('confirmed_unsaved');
    expect(state.validatedDraft?.confirmed).toBe(true);
    expect(state.validatedDraft?.saved).toBe(false);
    expect(state.confirmation).toEqual({
      confirmationMethod: 'voice',
      confirmationKeyword: 'Avunu',
      confirmedAt: ISO_TS_1
    });

    // Duplicate confirmation attempt does not overwrite confirmedAt or confirmationMethod
    const dupState = entryPipelineReducer(state, {
      type: 'CONFIRM_DRAFT',
      method: 'button',
      keyword: null,
      confirmedAt: ISO_TS_2
    });
    expect(dupState).toBe(state);
  });

  it('10. handles No / Kaadu / Nahi rejection back to needs_review and preserves form values & draftId', () => {
    let state = stageValidDraft('hi');
    state = entryPipelineReducer(state, { type: 'START_READBACK', readbackText: 'Hindi summary' });
    state = entryPipelineReducer(state, {
      type: 'COMPLETE_READBACK',
      outcome: 'fallback_missing_voice',
      reason: 'No hi-IN TTS voice',
      voiceLangUsed: null
    });
    expect(state.status).toBe('awaiting_confirmation');

    state = entryPipelineReducer(state, {
      type: 'REJECT_CONFIRMATION',
      keyword: 'Nahi'
    });
    expect(state.status).toBe('needs_review');
    expect(state.draftId).toBe(DRAFT_ID_1);
    expect(state.validatedDraft).toBeNull();
    expect(state.confirmation).toBeNull();
    expect(state.formValues.childName).toBe('Demo Ananya');
    expect(state.rejectionNote).toContain('Nahi');

    // Late stale COMPLETE_READBACK after rejection must be ignored
    const afterStaleComplete = entryPipelineReducer(state, {
      type: 'COMPLETE_READBACK',
      outcome: 'completed',
      reason: null,
      voiceLangUsed: 'hi-IN'
    });
    expect(afterStaleComplete.status).toBe('needs_review');

    // Editing a field after confirmation clears prior confirmation cleanly
    let confirmed = stageValidDraft('en');
    confirmed = entryPipelineReducer(confirmed, { type: 'START_READBACK', readbackText: 'EN' });
    confirmed = entryPipelineReducer(confirmed, {
      type: 'COMPLETE_READBACK',
      outcome: 'completed',
      reason: null,
      voiceLangUsed: 'en-IN'
    });
    confirmed = entryPipelineReducer(confirmed, {
      type: 'CONFIRM_DRAFT',
      method: 'button',
      keyword: null,
      confirmedAt: ISO_TS_1
    });
    expect(confirmed.status).toBe('confirmed_unsaved');

    const editedAfterConfirm = entryPipelineReducer(confirmed, {
      type: 'UPDATE_FIELD',
      field: 'weightKg',
      value: '12.0'
    });
    expect(editedAfterConfirm.status).toBe('needs_review');
    expect(editedAfterConfirm.validatedDraft).toBeNull();
    expect(editedAfterConfirm.confirmation).toBeNull();
    expect(editedAfterConfirm.priorReviewCleared).toBe(true);

    const cleared = entryPipelineReducer(confirmed, {
      type: 'CLEAR_DRAFT',
      draftId: DRAFT_ID_2
    });
    expect(cleared.status).toBe('idle');
    expect(cleared.draftId).toBe(DRAFT_ID_2);
    expect(cleared.confirmation).toBeNull();
  });

  it('11. runWithExclusiveLock blocks concurrent same-tick confirmations and always releases lock in finally', async () => {
    const lockRef = { current: false };
    let executions = 0;

    let releaseFirst!: () => void;
    const firstCall = runWithExclusiveLock(lockRef, () => {
      executions += 1;
      return new Promise<string>((resolve) => {
        releaseFirst = () => resolve('confirmed');
      });
    });

    // Lock is acquired synchronously before await
    expect(lockRef.current).toBe(true);

    const secondCall = await runWithExclusiveLock(lockRef, () => {
      executions += 1;
      return 'duplicate';
    });
    expect(secondCall).toEqual({ executed: false });
    expect(executions).toBe(1);

    releaseFirst();
    expect(await firstCall).toEqual({ executed: true, value: 'confirmed' });
    expect(lockRef.current).toBe(false);

    // Must release in finally even if callback throws
    await expect(
      runWithExclusiveLock(lockRef, () => {
        throw new Error('simulated failure');
      })
    ).rejects.toThrow('simulated failure');
    expect(lockRef.current).toBe(false);

    // Retry works immediately after finally release
    const retry = await runWithExclusiveLock(lockRef, () => 'recovered');
    expect(retry).toEqual({ executed: true, value: 'recovered' });
    expect(lockRef.current).toBe(false);
  });

  it('12. does not auto-start confirmation SpeechRecognition after TTS; ignores interim, unrelated, and mic error inputs before explicit confirmation', () => {
    vi.useFakeTimers();
    MockConfirmSpeechRecognition.reset();

    const synth = new MockSpeechSynthesis([{ lang: 'te-IN', name: 'Telugu Voice' }]);
    let state = stageValidDraft('te');
    state = entryPipelineReducer(state, {
      type: 'START_READBACK',
      readbackText: buildReadbackSummary(state.validatedDraft!)
    });

    startReadbackSession(
      state.readback.text!,
      'te',
      (res) => {
        state = entryPipelineReducer(state, {
          type: 'COMPLETE_READBACK',
          outcome: res.outcome,
          reason: res.reason,
          voiceLangUsed: res.voiceLangUsed
        });
      },
      { env: { speechSynthesis: synth, SpeechSynthesisUtterance: MockUtterance } }
    );

    MockUtterance.lastInstance?.onend?.();
    vi.advanceTimersByTime(DEFAULT_READBACK_COOLDOWN_MS);
    expect(state.status).toBe('awaiting_confirmation');
    // Condition 1: zero SpeechRecognition instances auto-started after TTS + cooldown
    expect(MockConfirmSpeechRecognition.instances).toHaveLength(0);

    // Simulate user deliberately clicking Start Voice Confirmation
    const ignoredPhrases: string[] = [];
    const confirmSession = startSpeechSession(MockConfirmSpeechRecognition, 'te', {
      onStatusChange: () => undefined,
      onInterimTranscript: () => undefined,
      onFinalTranscript: (chunk) => {
        const match = matchConfirmationKeyword(chunk);
        if (match.intent === 'confirm') {
          state = entryPipelineReducer(state, {
            type: 'CONFIRM_DRAFT',
            method: 'voice',
            keyword: match.matchedKeyword,
            confirmedAt: ISO_TS_1
          });
        } else {
          ignoredPhrases.push(chunk);
        }
      },
      onError: () => undefined
    });

    const rec = MockConfirmSpeechRecognition.instances[0];
    rec.onstart?.();

    // Interim transcript, unrelated sentence, contradictory phrase, and no-speech error must NOT confirm
    rec.onresult?.(makeSpeechEvent(0, [['Avunu', false]]));
    rec.onresult?.(makeSpeechEvent(0, [['Avunu change height', true]]));
    rec.onresult?.(
      makeSpeechEvent(1, [
        ['Avunu change height', true],
        ['yes no', true]
      ])
    );
    rec.onerror?.({ error: 'no-speech' });
    rec.onend?.();
    vi.advanceTimersByTime(150);

    expect(MockConfirmSpeechRecognition.instances).toHaveLength(2);
    expect(state.status).toBe('awaiting_confirmation');
    expect(ignoredPhrases).toEqual(['Avunu change height', 'yes no']);

    // Standalone exact Telugu confirmation after restart succeeds cleanly without storage save
    const rec2 = MockConfirmSpeechRecognition.instances[1];
    rec2.onstart?.();
    rec2.onresult?.(makeSpeechEvent(0, [['అవును!', true]]));
    expect(state.status).toBe('confirmed_unsaved');
    expect(state.validatedDraft?.confirmed).toBe(true);
    expect(state.validatedDraft?.saved).toBe(false);
    expect(state.confirmation?.confirmationKeyword).toBe('అవును');

    confirmSession.abort();
    vi.useRealTimers();
  });
});
