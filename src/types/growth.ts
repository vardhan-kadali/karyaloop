import type {
  AppLanguage,
  ConfirmationIntent,
  ConfirmationMethod,
  DraftConfirmationDetails
} from '../../server/validation/confirmationRules';
import type {
  AgeUnit,
  ApiErrorResponse,
  GrowthRecord,
  HealthPayload,
  InputMode,
  ScreeningFlag,
  ServerGrowthRecord,
  ServerRecordsListResponse,
  StorageWriteErrorResponse,
  SyncBatchRequest,
  SyncBatchResponse,
  SyncFailureCode,
  SyncItemFailure,
  SyncItemSuccess,
  SyncItemSuccessStatus,
  SyncRecordPayload,
  SyncStatus
} from '../../server/validation/syncValidation';

export type {
  AgeUnit,
  ApiErrorResponse,
  AppLanguage,
  ConfirmationIntent,
  ConfirmationMethod,
  DraftConfirmationDetails,
  GrowthRecord,
  HealthPayload,
  InputMode,
  ScreeningFlag,
  ServerGrowthRecord,
  ServerRecordsListResponse,
  StorageWriteErrorResponse,
  SyncBatchRequest,
  SyncBatchResponse,
  SyncFailureCode,
  SyncItemFailure,
  SyncItemSuccess,
  SyncItemSuccessStatus,
  SyncRecordPayload,
  SyncStatus
};

export type GrowthFieldKey = 'childName' | 'ageMonths' | 'weightKg' | 'heightCm';

export type FormErrorFieldKey = GrowthFieldKey | 'rawTranscript';

export type BrowserNetworkStatus = 'online' | 'offline';

export type BackendStatus = 'checking' | 'reachable' | 'unreachable';

export type LocalStorageHealthStatus = 'checking' | 'ready' | 'error';

export type EntryPipelineStatus =
  | 'idle'
  | 'needs_review'
  | 'draft_validated_unconfirmed'
  | 'speaking_readback'
  | 'awaiting_confirmation'
  | 'confirmed_unsaved'
  | 'saving'
  | 'saved_local'
  | 'save_error';

export type ReadbackOutcome =
  | 'idle'
  | 'speaking'
  | 'completed'
  | 'fallback_unsupported'
  | 'fallback_missing_voice'
  | 'fallback_timeout'
  | 'fallback_error'
  | 'skipped'
  | 'cancelled';

export interface DraftReadbackState {
  text: string | null;
  outcome: ReadbackOutcome;
  reason: string | null;
  voiceLangUsed: VoiceLocaleCode | null;
}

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

export type LlmProviderName = 'openai_compatible' | 'gemini';
export type ExtractRequestLanguage = AppLanguage | 'auto';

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
  parserSource: 'rule_based' | 'llm_optional';
}

export interface OptionalExtractRequest {
  transcript: string;
  language: ExtractRequestLanguage;
}

export interface OptionalExtractResponse {
  ok: true;
  provider: LlmProviderName;
  model: string;
  suggestionOnly: true;
  parsed: ParsedGrowthFields;
}

export interface LlmSuggestionMeta {
  provider: LlmProviderName;
  model: string;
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
  confirmed: boolean;
  saved: false;
}

export interface QueueSyncCounts {
  total: number;
  pendingSync: number;
  syncing: number;
  synced: number;
  syncFailed: number;
  retryableFailed: number;
  nonRetryableFailed: number;
}

export interface ClientSyncRunSummary {
  executed: boolean;
  skipReason?: 'already_syncing' | 'locked_by_other_tab' | 'no_eligible_records';
  attemptedCount: number;
  syncedCount: number;
  failedCount: number;
  nonRetryableFailedCount: number;
  retryableFailedCount: number;
  errorMessage: string | null;
  completedAt: string;
}

export interface CorrectionTargetMetadata {
  recordId: string;
  originalRecord: GrowthRecord;
  originalUpdatedAt: string;
  minNextUpdatedAtMs: number;
  hasFieldEdits: boolean;
}

export type SaveFailureCode = 'STORAGE_ERROR' | 'STALE_CORRECTION';

export interface DemoScreeningEvaluation {
  screeningFlag: Exclude<ScreeningFlag, 'unscreened'>;
  screeningLabel: string;
  disclaimerTitle: string;
  disclaimerText: string;
  triggerReason: string;
  isAlert: boolean;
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
  llmSuggestionMeta: LlmSuggestionMeta | null;
  extractionConflicts: string[];
  errors: FieldValidationErrors;
  missingFields: GrowthFieldKey[];
  validationAttempted: boolean;
  transcriptSubmitted: boolean;
  priorReviewCleared: boolean;
  demoReviewRequested: boolean;
  demoScreening: DemoScreeningEvaluation | null;
  validatedDraft: ValidatedGrowthDraft | null;
  readback: DraftReadbackState;
  confirmation: DraftConfirmationDetails | null;
  pendingRecord: GrowthRecord | null;
  lastSavedRecord: GrowthRecord | null;
  saveError: string | null;
  saveErrorCode: SaveFailureCode | null;
  rejectionNote: string | null;
  correctionTarget: CorrectionTargetMetadata | null;
}
