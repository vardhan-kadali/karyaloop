import type { SampleVoiceClip } from '../types/growth';
import { SAMPLE_VOICE_CLIPS } from '../voice/sampleClips';

interface SampleVoiceClipsProps {
  onUseClip: (clip: SampleVoiceClip) => void;
}

export function SampleVoiceClips({ onUseClip }: SampleVoiceClipsProps) {
  return (
    <div className="sample-clips-section" aria-label="Sample Voice Clips">
      <div className="sample-header">
        <h3>Offline Sample Voice Clips (Demo Fallback)</h3>
        <p className="field-hint">
          Play synthesized audio clips locally and tap <strong>Use Transcript</strong> to test
          Telugu, Hindi, or English parsing without a microphone.
        </p>
      </div>

      <ul className="sample-list">
        {SAMPLE_VOICE_CLIPS.map((clip) => (
          <li key={clip.id} className="sample-item">
            <div className="sample-item-top">
              <strong>{clip.label}</strong>
              <span className="mode-badge">{clip.language}</span>
            </div>

            <audio
              controls
              preload="metadata"
              className="sample-audio"
              src={clip.audioUrl}
              aria-label={`Play ${clip.label}`}
            >
              Your browser does not support audio playback.
            </audio>

            <p className="sample-transcript">&ldquo;{clip.transcript}&rdquo;</p>
            <p className="field-hint">{clip.notes}</p>

            <button
              type="button"
              className="btn-secondary sample-use-btn"
              onClick={() => onUseClip(clip)}
            >
              Use Transcript
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
