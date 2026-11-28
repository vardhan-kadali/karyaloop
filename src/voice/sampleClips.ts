import type { SampleVoiceClip } from '../types/growth';

/**
 * Bundled synthetic demo audio clips paired with matching transcripts (Q2 Option B).
 * Audio is played strictly via <audio>; Use Transcript populates text directly without
 * passing audio into Web Speech SpeechRecognition.
 */
export const SAMPLE_VOICE_CLIPS: ReadonlyArray<SampleVoiceClip> = [
  {
    id: 'sample-te-01',
    label: 'Telugu Sample — Demo Ananya (3 yrs, 11.5 kg, 120 cm)',
    language: 'te',
    audioUrl: '/samples/sample-te-01.wav',
    transcript:
      'Demo Ananya, vayasu moodu samvatsaralu, baruvu padakondunnara kilo, etthu noota iravai cm',
    notes:
      'Telugu growth entry using moodu (3 yrs = 36 mo), padakondunnara (11.5 kg), and noota iravai (120 cm). Locally synthesized offline via Windows en-IN SSML phonetics (te-IN OS pack absent).'
  },
  {
    id: 'sample-hi-01',
    label: 'Hindi Sample — Demo Rohan (2.5 yrs, 15 kg, 105 cm)',
    language: 'hi',
    audioUrl: '/samples/sample-hi-01.wav',
    transcript: 'Demo Rohan, dhai saal, wajan pandrah kilo, lambai ek sau paanch cm',
    notes:
      'Hindi growth entry using dhai (2.5 yrs = 30 mo), pandrah (15 kg), and ek sau paanch (105 cm). Locally synthesized offline via Windows en-IN SSML phonetics (hi-IN OS pack absent).'
  },
  {
    id: 'sample-en-01',
    label: 'English Sample — Demo Aarav (2 yrs, 12.5 kg, 88 cm)',
    language: 'en',
    audioUrl: '/samples/sample-en-01.wav',
    transcript: 'Demo Aarav, 2 years, 12.5 kg, 88 cm',
    notes:
      'Indian English synthetic growth entry (24 mo, 12.5 kg, 88 cm). Locally synthesized offline via Windows Microsoft Heera (en-IN).'
  }
];
