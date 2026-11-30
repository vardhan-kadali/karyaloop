import type { AppUiTranslations } from '../i18n/translations';
import type { SampleVoiceClip } from '../types/growth';
import { SAMPLE_VOICE_CLIPS } from '../voice/sampleClips';

interface SampleVoiceClipsProps {
  onUseClip: (clip: SampleVoiceClip) => void;
  disabled?: boolean;
  t: AppUiTranslations['samples'];
}

export function SampleVoiceClips({
  onUseClip,
  disabled = false,
  t
}: SampleVoiceClipsProps) {
  return (
    <div className="sample-clips-section" aria-label={t.heading}>
      <div className="sample-header">
        <h3>{t.heading}</h3>
        <p className="field-hint">{t.hint}</p>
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
              aria-label={clip.label}
            >
              {t.unsupportedAudio}
            </audio>

            <p className="sample-transcript">&ldquo;{clip.transcript}&rdquo;</p>
            <p className="field-hint">{clip.notes}</p>

            <button
              type="button"
              className="btn-secondary sample-use-btn"
              disabled={disabled}
              onClick={() => onUseClip(clip)}
            >
              {t.useTranscriptBtn}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
