export type AppLanguage = 'en' | 'te' | 'hi';

export type InputMode = 'voice' | 'sample_clip' | 'typed';

export type AgeUnit = 'years' | 'months';

export type GrowthFieldKey = 'childName' | 'ageMonths' | 'weightKg' | 'heightCm';

export type FormErrorFieldKey = GrowthFieldKey | 'rawTranscript';

export type BrowserNetworkStatus = 'online' | 'offline';

export type BackendStatus = 'checking' | 'reachable' | 'unreachable';

export type EntryPipelineStatus =
  | 'idle'
  | 'needs_review'
  | 'draft_validated_unconfirmed';

export type VoiceLocaleCode = 'en-IN' | 'te-IN' | 'hi-IN';

export type VoiceCaptureStatus =
  | 'idle'
  | 'starting'
  | 'listening'
  | 'stopping'
  | 'permission_denied'
  | 'error'
  | 'unsupported';

export type VoiceErrorCode =
  | 'PERMISSION_DENIED'
  | 'NETWORK_ERROR'
  | 'AUDIO_CAPTURE'
  | 'NO_SPEECH'
  | 'LANGUAGE_NOT_SUPPORTED'
  | 'UNSUPPORTED_BROWSER'
  | 'INSECURE_CONTEXT'
  | 'START_FAILED'
  | 'UNKNOWN_ERROR';

export interface SampleVoiceClip {
  id: string;
  label: string;
  language: AppLanguage;
  audioUrl: string;
  transcript: string;
  notes: string;
}

export interface HealthPayload {
  status: string;
  service: string;
  timestamp: string;
  storage: {
    type: string;
    ready: boolean;
    recordCount: number;
  };
  llm: {
    configured: boolean;
    status: string;
  };
}

export interface ParsedGrowthFields {
  childName: string | null;
  ageMonths: number | null;
  ageInputValue: number | null;
  ageInputUnit: AgeUnit | null;
  weightKg: number | null;
  heightCm: number | null;
  unassignedNumbers: number[];
  detectedLanguage: AppLanguage | 'mixed';
  confidence: 'high' | 'partial' | 'low';
  missingFields: GrowthFieldKey[];
  warnings: string[];
  parserSource: 'rule_based';
}

export interface GrowthFormValues {
  childName: string;
  ageInputValue: string;
  ageInputUnit: AgeUnit;
  weightKg: string;
  heightCm: string;
}

export type FieldValidationErrors = Partial<Record<FormErrorFieldKey, string>>;

export interface ValidatedGrowthDraft {
  id: string;
  childName: string;
  ageMonths: number;
  ageInputValue: number;
  ageInputUnit: AgeUnit;
  weightKg: number;
  heightCm: number;
  language: AppLanguage;
  inputMode: InputMode;
  rawTranscript: string;
  isDemoData: true;
  confirmed: false;
  saved: false;
}

export interface GrowthEntryWorkflowState {
  draftId: string;
  status: EntryPipelineStatus;
  language: AppLanguage;
  inputMode: InputMode;
  rawTranscript: string;
  formValues: GrowthFormValues;
  manualFields: Record<GrowthFieldKey, boolean>;
  parsedResult: ParsedGrowthFields | null;
  extractionConflicts: string[];
  errors: FieldValidationErrors;
  missingFields: GrowthFieldKey[];
  validationAttempted: boolean;
  transcriptSubmitted: boolean;
  priorReviewCleared: boolean;
  validatedDraft: ValidatedGrowthDraft | null;
}
