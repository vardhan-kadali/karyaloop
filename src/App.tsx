import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { DraftReviewCard } from './components/DraftReviewCard';
import { GrowthEntryForm } from './components/GrowthEntryForm';
import { LocalRecordsCard } from './components/LocalRecordsCard';
import { PrintableRegister } from './components/PrintableRegister';
import { SummaryStrip } from './components/SummaryStrip';
import { type ApiReachability, SystemReadinessCard } from './components/SystemReadinessCard';
import { TypedTranscriptPanel } from './components/TypedTranscriptPanel';
import {
  buildGrowthRecordsCsv,
  formatCsvFilename,
  triggerCsvBrowserDownload
} from './export/csvExport';
import { buildPrintRegisterModel } from './export/printRegister';
import {
  describeActiveFilters,
  filterLocalRecords,
  INITIAL_RECORDS_FILTER,
  type RecordsFilterState
} from './export/recordsQuery';
import { UI_LANGUAGE_OPTIONS, UI_TRANSLATIONS } from './i18n/translations';
import {
  activateWaitingServiceWorker,
  hasBlockingActiveDraft,
  registerKaryaLoopServiceWorker,
  type ServiceWorkerLike
} from './pwa/swRegistration';
import { requestOptionalLlmExtract } from './services/extractClient';
import {
  createInitialWorkflowState,
  type EditableTextField,
  entryPipelineReducer,
  runWithExclusiveLock
} from './state/entryPipeline';
import { getKaryaLoopDb } from './storage/db';
import { evaluateDemoScreening } from './screening/demoScreening';
import {
  buildCorrectedGrowthRecord,
  buildGrowthRecord,
  type ExpectedCorrectionSnapshot,
  formatStorageError,
  hasCorrectedContentChanges,
  listLocalGrowthRecords,
  saveConfirmedRecord,
  saveCorrectedRecord,
  StaleCorrectionConflictError
} from './storage/growthStorage';
import {
  computeQueueSyncCounts,
  recoverInterruptedSyncingRecords,
  syncPendingRecords
} from './storage/syncManager';
import type {
  AgeUnit,
  AppLanguage,
  ClientSyncRunSummary,
  ConfirmationMethod,
  DraftConfirmationDetails,
  GrowthRecord,
  HealthPayload,
  LocalStorageHealthStatus,
  SampleVoiceClip,
  ValidatedGrowthDraft
} from './types/growth';
import {
  createDraftId,
  parseStrictUtcMs,
  validateGrowthFormInput,
  validateRawTranscript
} from './utils/growthValidation';
import {
  createStaleGuardedHealthProbeRunner,
  resolveRuntimeApiTimeouts,
  startSlowWakeWatch,
  type StaleGuardedHealthProbeRunner
} from './utils/networkTimeouts';
import {
  buildReadbackSummary,
  type ReadbackSessionHandle,
  requestDictationAbort,
  setAudioCaptureBusyReason,
  startReadbackSession
} from './voice/speechSynthesis';

type SyncTriggerSource = 'startup' | 'post_save' | 'online' | 'manual';

interface HealthProbeOutcome {
  reachable: boolean;
  storageReady: boolean;
}

const UI_LANGUAGE_STORAGE_KEY = 'karyaloop_ui_language';

function readInitialUiLanguage(): AppLanguage {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(UI_LANGUAGE_STORAGE_KEY);
      if (saved === 'en' || saved === 'te' || saved === 'hi') {
        return saved;
      }
    }
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return 'en';
}

export function App() {
  const [uiLanguage, setUiLanguage] = useState<AppLanguage>(readInitialUiLanguage);
  const [apiStatus, setApiStatus] = useState<ApiReachability>('checking');
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [browserOnline, setBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [localRecords, setLocalRecords] = useState<GrowthRecord[]>([]);
  const [localStorageStatus, setLocalStorageStatus] =
    useState<LocalStorageHealthStatus>('checking');
  const [localStorageError, setLocalStorageError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isWakingServer, setIsWakingServer] = useState(false);
  const [lastSyncSummary, setLastSyncSummary] = useState<ClientSyncRunSummary | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [recordsFilter, setRecordsFilter] = useState<RecordsFilterState>(INITIAL_RECORDS_FILTER);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [waitingSwWorker, setWaitingSwWorker] = useState<ServiceWorkerLike | null>(null);
  const [updatePromptDismissed, setUpdatePromptDismissed] = useState(false);
  const [updateNotice, setUpdateNotice] = useState<string | null>(null);
  const [isAiExtracting, setIsAiExtracting] = useState(false);
  const [aiExtractNotice, setAiExtractNotice] = useState<string | null>(null);
  const [aiExtractError, setAiExtractError] = useState<string | null>(null);

  const [workflowState, dispatch] = useReducer(
    entryPipelineReducer,
    undefined,
    () => createInitialWorkflowState(createDraftId())
  );

  const workflowRef = useRef(workflowState);
  workflowRef.current = workflowState;

  const mountedRef = useRef(true);
  const readbackHandleRef = useRef<ReadbackSessionHandle | null>(null);
  const savingLockRef = useRef(false);
  const confirmedDraftIdRef = useRef<string | null>(null);
  const syncLockRef = useRef(false);
  const correctionRecordIdRef = useRef<string | null>(null);
  const browserOnlineRef = useRef(browserOnline);
  browserOnlineRef.current = browserOnline;
  const bootCompletedRef = useRef(false);
  const trailingPostSaveSyncRef = useRef(false);
  const pendingOnlineTriggerRef = useRef(false);
  const userRequestedUpdateRef = useRef(false);
  const aiExtractAbortRef = useRef<AbortController | null>(null);
  const aiExtractSeqRef = useRef(0);
  const aiExtractStopWakeRef = useRef<(() => void) | null>(null);
  const healthRunnerRef = useRef<StaleGuardedHealthProbeRunner | null>(null);
  const activeWakingOpsRef = useRef<Set<string>>(new Set());
  const activeStopWatchesRef = useRef<Set<() => void>>(new Set());
  const wakeWatchIdRef = useRef(0);

  const t = UI_TRANSLATIONS[uiLanguage];
  const isDraftBlockingUpdate = hasBlockingActiveDraft(workflowState);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = uiLanguage;
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, uiLanguage);
      }
    } catch {
      // Ignore storage persistence failures.
    }
  }, [uiLanguage]);

  const updateWakingOp = useCallback((opKey: string, waking: boolean) => {
    if (!mountedRef.current) {
      return;
    }
    if (waking) {
      activeWakingOpsRef.current.add(opKey);
    } else {
      activeWakingOpsRef.current.delete(opKey);
    }
    setIsWakingServer(activeWakingOpsRef.current.size > 0);
  }, []);

  const beginWakeWatch = useCallback(
    (prefix: string, timeoutMs: number, slowWakeDelayMs: number) => {
      const opKey = `${prefix}:${wakeWatchIdRef.current++}`;
      let cleaned = false;
      const rawStop = startSlowWakeWatch({
        timeoutMs,
        slowWakeDelayMs,
        onSlowWakeChange: (waking) => updateWakingOp(opKey, waking)
      });
      const stop = () => {
        if (cleaned) {
          return;
        }
        cleaned = true;
        activeStopWatchesRef.current.delete(stop);
        rawStop();
      };
      activeStopWatchesRef.current.add(stop);
      return stop;
    },
    [updateWakingOp]
  );

  const abortInFlightAiExtract = useCallback(() => {
    aiExtractSeqRef.current += 1;
    if (aiExtractAbortRef.current) {
      aiExtractAbortRef.current.abort();
      aiExtractAbortRef.current = null;
    }
    if (aiExtractStopWakeRef.current) {
      aiExtractStopWakeRef.current();
      aiExtractStopWakeRef.current = null;
    }
    if (mountedRef.current) {
      setIsAiExtracting(false);
    }
  }, []);

  useEffect(() => {
    const unregisterSw = registerKaryaLoopServiceWorker({
      getWorkflowState: () => workflowRef.current,
      isUserRequestedReload: () => userRequestedUpdateRef.current,
      onWaitingWorker: (worker) => {
        if (!mountedRef.current) {
          return;
        }
        setWaitingSwWorker(worker);
        setUpdatePromptDismissed(false);
        setUpdateNotice(null);
      }
    });
    return () => {
      unregisterSw();
      healthRunnerRef.current?.cancelActive();
      for (const stop of Array.from(activeStopWatchesRef.current)) {
        stop();
      }
      activeStopWatchesRef.current.clear();
      activeWakingOpsRef.current.clear();
      abortInFlightAiExtract();
    };
  }, [abortInFlightAiExtract]);

  const queueCounts = useMemo(() => computeQueueSyncCounts(localRecords), [localRecords]);

  const filteredRecords = useMemo(
    () => filterLocalRecords(localRecords, recordsFilter),
    [localRecords, recordsFilter]
  );

  const filterSummary = useMemo(
    () => describeActiveFilters(recordsFilter),
    [recordsFilter]
  );

  const printRegisterModel = useMemo(
    () =>
      buildPrintRegisterModel({
        visibleRecords: filteredRecords,
        totalLocalCount: localRecords.length,
        filterSummary
      }),
    [filteredRecords, localRecords.length, filterSummary]
  );

  const getExcludedCorrectionIds = useCallback((): string[] => {
    // correctionRecordIdRef is updated synchronously on correction start/save/cancel/reload
    // so immediate post_save sync never reads a stale pre-render workflowRef value.
    const activeId = correctionRecordIdRef.current;
    return activeId ? [activeId] : [];
  }, []);

  const refreshLocalRecords = useCallback(async () => {
    try {
      const records = await listLocalGrowthRecords(getKaryaLoopDb());
      if (!mountedRef.current) {
        return;
      }
      setLocalRecords(records);
      setLocalStorageStatus('ready');
      setLocalStorageError(null);
    } catch (err) {
      if (!mountedRef.current) {
        return;
      }
      setLocalStorageStatus('error');
      setLocalStorageError(err instanceof Error ? err.message : formatStorageError(err));
    }
  }, []);

  const cancelActiveReadback = useCallback(() => {
    if (readbackHandleRef.current) {
      readbackHandleRef.current.cancel();
      readbackHandleRef.current = null;
    }
  }, []);

  const beginReadbackForDraft = useCallback(
    (draft: ValidatedGrowthDraft) => {
      // Half-duplex echo gate: shut down active M3 dictation before starting speechSynthesis
      requestDictationAbort();
      cancelActiveReadback();

      const summaryText = buildReadbackSummary(draft);
      dispatch({ type: 'START_READBACK', readbackText: summaryText });

      let completedSync = false;
      const handle = startReadbackSession(summaryText, draft.language, (result) => {
        completedSync = true;
        readbackHandleRef.current = null;
        dispatch({
          type: 'COMPLETE_READBACK',
          outcome: result.outcome,
          reason: result.reason,
          voiceLangUsed: result.voiceLangUsed
        });
      });

      if (!completedSync) {
        readbackHandleRef.current = handle;
      }
    },
    [cancelActiveReadback]
  );

  // Sync half-duplex busy state and guarantee cleanup on draftId/language changes or unmount
  useEffect(() => {
    if (workflowState.status === 'speaking_readback') {
      setAudioCaptureBusyReason(
        'Dictation mic is paused while spoken read-back finishes (half-duplex echo protection).'
      );
    } else if (workflowState.status === 'awaiting_confirmation') {
      setAudioCaptureBusyReason(
        'Dictation mic is paused during explicit confirmation. Confirm/Reject below or edit a field.'
      );
    } else if (
      workflowState.status === 'confirmed_unsaved' ||
      workflowState.status === 'saving' ||
      workflowState.status === 'saved_local' ||
      (workflowState.status === 'save_error' &&
        workflowState.saveErrorCode === 'STALE_CORRECTION')
    ) {
      setAudioCaptureBusyReason(
        'Dictation mic is paused while saved or stale-conflict draft state is locked.'
      );
    } else {
      setAudioCaptureBusyReason(null);
    }
  }, [workflowState.status, workflowState.saveErrorCode]);

  useEffect(() => {
    confirmedDraftIdRef.current = null;
    return () => {
      cancelActiveReadback();
      setAudioCaptureBusyReason(null);
    };
  }, [workflowState.draftId, workflowState.language, cancelActiveReadback]);

  const checkHealth = useCallback(async (): Promise<HealthProbeOutcome> => {
    if (mountedRef.current) {
      setApiStatus('checking');
      setHealthError(null);
    }

    const runtimeTimeouts = resolveRuntimeApiTimeouts();
    if (!healthRunnerRef.current) {
      healthRunnerRef.current = createStaleGuardedHealthProbeRunner();
    }

    const result = await healthRunnerRef.current.probe({
      timeoutMs: runtimeTimeouts.healthTimeoutMs,
      slowWakeDelayMs: runtimeTimeouts.slowWakeDelayMs,
      onSlowWakeChange: (waking) => updateWakingOp('health', waking)
    });

    if (result.kind === 'stale' || result.kind === 'aborted' || !mountedRef.current) {
      return {
        reachable: result.reachable,
        storageReady: result.storageReady
      };
    }

    if (result.kind === 'ok' && result.health) {
      setHealth(result.health);
      setApiStatus(result.reachable ? 'reachable' : 'unreachable');
      if (!result.reachable && result.errorMessage) {
        setHealthError(result.errorMessage);
      }
    } else {
      setHealth(null);
      setApiStatus('unreachable');
      setHealthError(result.errorMessage ?? 'Health probe failed');
    }

    return {
      reachable: result.reachable,
      storageReady: result.storageReady
    };
  }, [updateWakingOp]);

  const applySyncSummary = useCallback(
    async (
      summary: ClientSyncRunSummary,
      trigger: SyncTriggerSource
    ): Promise<void> => {
      if (summary.skipReason === 'already_syncing') {
        if (trigger === 'post_save') {
          trailingPostSaveSyncRef.current = true;
        } else if (trigger === 'manual' && mountedRef.current) {
          setSyncNotice('A sync cycle is already in progress.');
        }
        return;
      }

      if (summary.skipReason === 'locked_by_other_tab') {
        if (trigger === 'manual' && mountedRef.current) {
          setSyncNotice(
            'Another browser tab holds the sync lock. Try Sync Now after it finishes.'
          );
        }
        return;
      }

      await refreshLocalRecords();
      if (!mountedRef.current) {
        return;
      }

      if (summary.skipReason === 'no_eligible_records') {
        if (summary.errorMessage || summary.failedCount > 0) {
          setLastSyncSummary(summary);
          setSyncNotice(
            summary.errorMessage ??
              `${summary.failedCount} invalid local record(s) require manual correction below.`
          );
        } else if (trigger === 'manual') {
          setSyncNotice('No pending or retryable failed records need syncing.');
        }
        return;
      }

      if (!summary.executed) {
        setLastSyncSummary(summary);
        setSyncNotice(
          summary.errorMessage ?? 'Sync could not execute in this environment.'
        );
        return;
      }

      setLastSyncSummary(summary);
      if (summary.attemptedCount > 0) {
        await checkHealth();
        if (!mountedRef.current) {
          return;
        }
      }

      if (summary.errorMessage) {
        setSyncNotice(
          summary.syncedCount > 0
            ? `Synced ${summary.syncedCount}/${summary.attemptedCount} record(s); sync error: ${summary.errorMessage}`
            : summary.errorMessage
        );
        return;
      }

      if (summary.failedCount > 0) {
        const actionNeededNote =
          summary.nonRetryableFailedCount > 0
            ? ` ${summary.nonRetryableFailedCount} require manual correction below.`
            : ' Retryable failures can be synced again with Sync Now.';
        setSyncNotice(
          `Synced ${summary.syncedCount}/${summary.attemptedCount} record(s); ${summary.failedCount} failed.${actionNeededNote}`
        );
        return;
      }

      if (summary.syncedCount > 0) {
        setSyncNotice(
          `Synced ${summary.syncedCount} pending record(s) to the server store.`
        );
        return;
      }

      if (trigger === 'manual') {
        setSyncNotice('Sync did not complete; pending records remain safely queued.');
      }
    },
    [checkHealth, refreshLocalRecords]
  );

  const runSync = useCallback(
    async (trigger: SyncTriggerSource): Promise<ClientSyncRunSummary | null> => {
      const ownsSyncIndicator = !syncLockRef.current;
      if (mountedRef.current && ownsSyncIndicator) {
        setIsSyncing(true);
        if (trigger === 'manual') {
          setSyncNotice('Starting manual sync with local Express store...');
        }
      }

      const runtimeTimeouts = resolveRuntimeApiTimeouts();
      const stopWakeWatch = ownsSyncIndicator
        ? beginWakeWatch('sync', runtimeTimeouts.syncTimeoutMs, runtimeTimeouts.slowWakeDelayMs)
        : () => {};

      let summary: ClientSyncRunSummary | null = null;
      try {
        summary = await syncPendingRecords({
          db: getKaryaLoopDb(),
          lockRef: syncLockRef,
          timeoutMs: runtimeTimeouts.syncTimeoutMs,
          excludedRecordIds: getExcludedCorrectionIds()
        });
        await applySyncSummary(summary, trigger);

        if (
          ownsSyncIndicator &&
          summary.skipReason !== 'already_syncing' &&
          trailingPostSaveSyncRef.current &&
          mountedRef.current &&
          browserOnlineRef.current
        ) {
          trailingPostSaveSyncRef.current = false;
          const followUp = await syncPendingRecords({
            db: getKaryaLoopDb(),
            lockRef: syncLockRef,
            timeoutMs: runtimeTimeouts.syncTimeoutMs,
            excludedRecordIds: getExcludedCorrectionIds()
          });
          await applySyncSummary(followUp, 'post_save');
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Sync run failed unexpectedly.';
        if (mountedRef.current) {
          setSyncNotice(message);
        }
        await refreshLocalRecords();
      } finally {
        stopWakeWatch();
        if (mountedRef.current && ownsSyncIndicator) {
          setIsSyncing(false);
        }
      }

      return summary;
    },
    [applySyncSummary, beginWakeWatch, getExcludedCorrectionIds, refreshLocalRecords]
  );

  // Sequential single-path startup pipeline: hydrate local DB -> probe /api/health ->
  // run syncPendingRecords() (which owns startup crash recovery under Web Lock) when online & ready,
  // OR run recoverInterruptedSyncingRecords() only when offline/unreachable. Never runs both concurrently.
  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    const runStartupPipeline = async () => {
      await refreshLocalRecords();
      if (cancelled || !mountedRef.current) {
        return;
      }

      const probe = await checkHealth();
      if (cancelled || !mountedRef.current) {
        return;
      }

      if (browserOnlineRef.current && probe.reachable && probe.storageReady) {
        await runSync('startup');
      } else {
        try {
          const recovery = await recoverInterruptedSyncingRecords({
            db: getKaryaLoopDb(),
            lockRef: syncLockRef,
            excludedRecordIds: getExcludedCorrectionIds()
          });
          if (!cancelled && mountedRef.current && recovery.recoveredCount > 0) {
            setSyncNotice(
              `Recovered ${recovery.recoveredCount} interrupted syncing record(s) back to pending sync.`
            );
          }
        } catch {
          // Storage read/write errors are reported honestly via refreshLocalRecords below.
        }
        await refreshLocalRecords();
      }

      if (cancelled || !mountedRef.current) {
        return;
      }
      bootCompletedRef.current = true;

      if (
        (pendingOnlineTriggerRef.current || trailingPostSaveSyncRef.current) &&
        browserOnlineRef.current
      ) {
        const hadPostSave = trailingPostSaveSyncRef.current;
        pendingOnlineTriggerRef.current = false;
        trailingPostSaveSyncRef.current = false;
        const reconnectProbe = await checkHealth();
        if (
          !cancelled &&
          mountedRef.current &&
          reconnectProbe.reachable &&
          reconnectProbe.storageReady
        ) {
          await runSync(hadPostSave ? 'post_save' : 'online');
        }
      }
    };

    void runStartupPipeline();

    return () => {
      cancelled = true;
      mountedRef.current = false;
    };
  }, [checkHealth, getExcludedCorrectionIds, refreshLocalRecords, runSync]);

  useEffect(() => {
    const onOnline = () => {
      browserOnlineRef.current = true;
      setBrowserOnline(true);

      if (!bootCompletedRef.current) {
        pendingOnlineTriggerRef.current = true;
        return;
      }

      void (async () => {
        const probe = await checkHealth();
        if (mountedRef.current && probe.reachable && probe.storageReady) {
          await runSync('online');
        }
      })();
    };

    const onOffline = () => {
      browserOnlineRef.current = false;
      setBrowserOnline(false);
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [checkHealth, runSync]);

  const handleLanguageChange = useCallback(
    (language: AppLanguage) => {
      abortInFlightAiExtract();
      setAiExtractNotice(null);
      setAiExtractError(null);
      cancelActiveReadback();
      confirmedDraftIdRef.current = null;
      dispatch({ type: 'SET_LANGUAGE', language });
    },
    [abortInFlightAiExtract, cancelActiveReadback]
  );

  const handleTranscriptChange = useCallback(
    (rawTranscript: string) => {
      abortInFlightAiExtract();
      setAiExtractNotice(null);
      setAiExtractError(null);
      cancelActiveReadback();
      confirmedDraftIdRef.current = null;
      dispatch({ type: 'UPDATE_TRANSCRIPT', rawTranscript });
    },
    [abortInFlightAiExtract, cancelActiveReadback]
  );

  const handleExtractFields = useCallback(() => {
    abortInFlightAiExtract();
    setAiExtractNotice(null);
    setAiExtractError(null);
    cancelActiveReadback();
    confirmedDraftIdRef.current = null;
    dispatch({ type: 'EXTRACT_TRANSCRIPT' });
  }, [abortInFlightAiExtract, cancelActiveReadback]);

  const handleExtractWithLlm = useCallback(() => {
    const current = workflowRef.current;
    if (
      current.status === 'saving' ||
      current.status === 'saved_local' ||
      (current.status === 'save_error' && current.saveErrorCode === 'STALE_CORRECTION')
    ) {
      return;
    }

    const transcriptRes = validateRawTranscript(current.rawTranscript);
    if (current.rawTranscript.trim().length === 0 || !transcriptRes.ok) {
      setAiExtractError(null);
      setAiExtractNotice(null);
      dispatch({ type: 'EXTRACT_TRANSCRIPT' });
      return;
    }

    abortInFlightAiExtract();
    const runtimeTimeouts = resolveRuntimeApiTimeouts();
    const requestSeq = aiExtractSeqRef.current + 1;
    aiExtractSeqRef.current = requestSeq;
    const targetDraftId = current.draftId;
    const sourceTranscript = current.rawTranscript;
    const controller = new AbortController();
    aiExtractAbortRef.current = controller;
    const stopWakeWatch = beginWakeWatch(
      'extract',
      runtimeTimeouts.extractTimeoutMs,
      runtimeTimeouts.slowWakeDelayMs
    );
    aiExtractStopWakeRef.current = stopWakeWatch;

    setIsAiExtracting(true);
    setAiExtractError(null);
    setAiExtractNotice(null);

    void requestOptionalLlmExtract({
      request: {
        transcript: sourceTranscript,
        language: current.language
      },
      timeoutMs: runtimeTimeouts.extractTimeoutMs,
      signal: controller.signal
    }).then((result) => {
      stopWakeWatch();
      if (aiExtractStopWakeRef.current === stopWakeWatch) {
        aiExtractStopWakeRef.current = null;
      }
      if (aiExtractSeqRef.current !== requestSeq || !mountedRef.current) {
        return;
      }
      aiExtractAbortRef.current = null;
      setIsAiExtracting(false);

      if (!result.ok) {
        if (result.code === 'ABORTED') {
          return;
        }
        setAiExtractError(result.message);
        return;
      }

      const latest = workflowRef.current;
      if (
        latest.draftId !== targetDraftId ||
        latest.rawTranscript !== sourceTranscript ||
        latest.status === 'saving' ||
        latest.status === 'saved_local' ||
        (latest.status === 'save_error' && latest.saveErrorCode === 'STALE_CORRECTION')
      ) {
        return;
      }

      cancelActiveReadback();
      confirmedDraftIdRef.current = null;
      dispatch({
        type: 'APPLY_EXTERNAL_EXTRACTION',
        parsed: result.data.parsed,
        sourceTranscript,
        targetDraftId,
        provider: result.data.provider,
        model: result.data.model
      });
      setAiExtractNotice(
        `${result.data.provider} (${result.data.model}): ${UI_TRANSLATIONS[uiLanguage].transcript.aiSuggestionNote}`
      );
    });
  }, [abortInFlightAiExtract, beginWakeWatch, cancelActiveReadback, uiLanguage]);

  const handleFinalVoiceTranscript = useCallback(
    (spokenTranscript: string) => {
      abortInFlightAiExtract();
      setAiExtractNotice(null);
      setAiExtractError(null);
      cancelActiveReadback();
      confirmedDraftIdRef.current = null;
      dispatch({ type: 'APPLY_VOICE_TRANSCRIPT', spokenTranscript });
    },
    [abortInFlightAiExtract, cancelActiveReadback]
  );

  const handleUseSampleClip = useCallback(
    (clip: SampleVoiceClip) => {
      abortInFlightAiExtract();
      setAiExtractNotice(null);
      setAiExtractError(null);
      cancelActiveReadback();
      confirmedDraftIdRef.current = null;
      dispatch({
        type: 'APPLY_SAMPLE_CLIP',
        transcript: clip.transcript,
        language: clip.language
      });
    },
    [abortInFlightAiExtract, cancelActiveReadback]
  );

  const handleFieldChange = useCallback(
    (field: EditableTextField, value: string) => {
      cancelActiveReadback();
      confirmedDraftIdRef.current = null;
      dispatch({ type: 'UPDATE_FIELD', field, value });
    },
    [cancelActiveReadback]
  );

  const handleAgeUnitChange = useCallback(
    (ageInputUnit: AgeUnit) => {
      cancelActiveReadback();
      confirmedDraftIdRef.current = null;
      dispatch({ type: 'UPDATE_AGE_UNIT', ageInputUnit });
    },
    [cancelActiveReadback]
  );

  const handleDemoReviewToggle = useCallback(
    (demoReviewRequested: boolean) => {
      cancelActiveReadback();
      confirmedDraftIdRef.current = null;
      dispatch({ type: 'SET_DEMO_REVIEW_REQUESTED', demoReviewRequested });
    },
    [cancelActiveReadback]
  );

  const handleSubmitReview = useCallback(() => {
    const current = workflowRef.current;
    if (
      current.status === 'saving' ||
      current.status === 'saved_local' ||
      (current.status === 'save_error' && current.saveErrorCode === 'STALE_CORRECTION')
    ) {
      return;
    }

    const summary = validateGrowthFormInput(current.formValues, current.rawTranscript);
    confirmedDraftIdRef.current = null;
    dispatch({ type: 'VALIDATE_AND_STAGE_REVIEW' });

    if (!summary.isValid || !summary.normalized) {
      cancelActiveReadback();
      return;
    }

    if (
      current.correctionTarget &&
      !hasCorrectedContentChanges(
        {
          childName: summary.normalized.childName,
          ageInputValue: summary.normalized.ageInputValue,
          ageInputUnit: summary.normalized.ageInputUnit,
          weightKg: summary.normalized.weightKg,
          heightCm: summary.normalized.heightCm,
          rawTranscript: summary.normalized.rawTranscript
        },
        current.correctionTarget.originalRecord
      )
    ) {
      cancelActiveReadback();
      return;
    }

    const stagedDraft: ValidatedGrowthDraft = {
      id: current.draftId,
      childName: summary.normalized.childName,
      ageMonths: summary.normalized.ageMonths,
      ageInputValue: summary.normalized.ageInputValue,
      ageInputUnit: summary.normalized.ageInputUnit,
      weightKg: summary.normalized.weightKg,
      heightCm: summary.normalized.heightCm,
      language: current.language,
      inputMode: current.inputMode,
      rawTranscript: summary.normalized.rawTranscript,
      isDemoData: true,
      confirmed: false,
      saved: false
    };

    beginReadbackForDraft(stagedDraft);
  }, [beginReadbackForDraft, cancelActiveReadback]);

  const handleReplayReadback = useCallback(() => {
    const current = workflowRef.current;
    if (!current.validatedDraft || current.validatedDraft.confirmed) {
      return;
    }
    beginReadbackForDraft(current.validatedDraft);
  }, [beginReadbackForDraft]);

  const handleSkipReadback = useCallback(() => {
    const current = workflowRef.current;
    if (current.status !== 'speaking_readback') {
      return;
    }
    cancelActiveReadback();
    dispatch({
      type: 'COMPLETE_READBACK',
      outcome: 'skipped',
      reason: 'Read-back skipped by user. Review the summary card and confirm or edit.',
      voiceLangUsed: null
    });
  }, [cancelActiveReadback]);

  const executeSaveForRecord = useCallback(
    async (
      recordToSave: GrowthRecord,
      expectedCorrectionSnapshot: ExpectedCorrectionSnapshot | null
    ) => {
      try {
        const savedRecord = expectedCorrectionSnapshot
          ? await saveCorrectedRecord(
              getKaryaLoopDb(),
              recordToSave,
              expectedCorrectionSnapshot
            )
          : await saveConfirmedRecord(getKaryaLoopDb(), recordToSave);

        const nextDraftId = createDraftId();
        confirmedDraftIdRef.current = null;
        if (expectedCorrectionSnapshot) {
          correctionRecordIdRef.current = null;
        }
        dispatch({
          type: 'SAVE_SUCCEEDED',
          savedRecord,
          nextDraftId
        });
        await refreshLocalRecords();

        if (mountedRef.current && browserOnlineRef.current) {
          void runSync('post_save');
        }
      } catch (err) {
        confirmedDraftIdRef.current = null;
        if (err instanceof StaleCorrectionConflictError) {
          await refreshLocalRecords();
          dispatch({
            type: 'SAVE_FAILED',
            error: err.message,
            conflictType: 'STALE_CORRECTION'
          });
          return;
        }
        const message = err instanceof Error ? err.message : formatStorageError(err);
        if (mountedRef.current) {
          setLocalStorageStatus('error');
          setLocalStorageError(message);
        }
        dispatch({
          type: 'SAVE_FAILED',
          error: message,
          conflictType: 'STORAGE_ERROR'
        });
      }
    },
    [refreshLocalRecords, runSync]
  );

  const handleConfirmDraft = useCallback(
    (method: ConfirmationMethod, keyword: string | null) => {
      void runWithExclusiveLock(savingLockRef, async () => {
        const current = workflowRef.current;
        if (
          current.status !== 'awaiting_confirmation' ||
          !current.validatedDraft ||
          current.validatedDraft.confirmed ||
          confirmedDraftIdRef.current === current.draftId
        ) {
          return;
        }
        confirmedDraftIdRef.current = current.draftId;
        cancelActiveReadback();

        const correctionTarget = current.correctionTarget;
        const origCreatedMs = correctionTarget
          ? (parseStrictUtcMs(correctionTarget.originalRecord.createdAt) ?? Date.now())
          : Date.now();
        const confirmedAtMs = Math.max(Date.now(), origCreatedMs);
        const confirmedAt = new Date(confirmedAtMs).toISOString();

        const confirmedDraft: ValidatedGrowthDraft = {
          ...current.validatedDraft,
          confirmed: true,
          saved: false
        };
        const confirmationDetails: DraftConfirmationDetails = {
          confirmationMethod: method,
          confirmationKeyword: keyword,
          confirmedAt
        };

        dispatch({
          type: 'CONFIRM_DRAFT',
          method,
          keyword,
          confirmedAt
        });
        dispatch({ type: 'START_SAVE' });

        const activeScreening =
          current.demoScreening ??
          evaluateDemoScreening({
            demoReviewRequested: current.demoReviewRequested
          });

        const buildRes = correctionTarget
          ? buildCorrectedGrowthRecord(
              confirmedDraft,
              confirmationDetails,
              correctionTarget,
              activeScreening
            )
          : buildGrowthRecord(confirmedDraft, confirmationDetails, activeScreening);
        if (!buildRes.ok) {
          confirmedDraftIdRef.current = null;
          return;
        }

        const expectedSnapshot: ExpectedCorrectionSnapshot | null = correctionTarget
          ? {
              id: correctionTarget.originalRecord.id,
              createdAt: correctionTarget.originalRecord.createdAt,
              updatedAt: correctionTarget.originalUpdatedAt
            }
          : null;

        await executeSaveForRecord(buildRes.value, expectedSnapshot);
      });
    },
    [cancelActiveReadback, executeSaveForRecord]
  );

  const handleRetrySave = useCallback(() => {
    void runWithExclusiveLock(savingLockRef, async () => {
      const current = workflowRef.current;
      if (
        current.status !== 'save_error' ||
        current.saveErrorCode === 'STALE_CORRECTION' ||
        !current.validatedDraft ||
        !current.validatedDraft.confirmed ||
        !current.confirmation ||
        !current.pendingRecord
      ) {
        return;
      }

      const expectedSnapshot: ExpectedCorrectionSnapshot | null = current.correctionTarget
        ? {
            id: current.correctionTarget.originalRecord.id,
            createdAt: current.correctionTarget.originalRecord.createdAt,
            updatedAt: current.correctionTarget.originalUpdatedAt
          }
        : null;

      dispatch({ type: 'RETRY_SAVE' });
      await executeSaveForRecord(current.pendingRecord, expectedSnapshot);
    });
  }, [executeSaveForRecord]);

  const handleEditFromSaveError = useCallback(() => {
    if (workflowRef.current.saveErrorCode === 'STALE_CORRECTION') {
      return;
    }
    cancelActiveReadback();
    confirmedDraftIdRef.current = null;
    dispatch({ type: 'EDIT_SAVE_ERROR_DRAFT' });
  }, [cancelActiveReadback]);

  const handleRejectConfirmation = useCallback(
    (keyword: string | null) => {
      cancelActiveReadback();
      confirmedDraftIdRef.current = null;
      dispatch({ type: 'REJECT_CONFIRMATION', keyword });
    },
    [cancelActiveReadback]
  );

  const handleClearDraft = useCallback(() => {
    if (workflowRef.current.status === 'saving') {
      return;
    }
    abortInFlightAiExtract();
    setAiExtractNotice(null);
    setAiExtractError(null);
    cancelActiveReadback();
    confirmedDraftIdRef.current = null;
    correctionRecordIdRef.current = null;
    setUpdateNotice(null);
    dispatch({ type: 'CLEAR_DRAFT', draftId: createDraftId() });
  }, [abortInFlightAiExtract, cancelActiveReadback]);

  const handleStartCorrection = useCallback(
    (record: GrowthRecord) => {
      if (
        workflowRef.current.status === 'saving' ||
        record.syncStatus !== 'sync_failed' ||
        record.syncRetryable !== false
      ) {
        return;
      }
      abortInFlightAiExtract();
      setAiExtractNotice(null);
      setAiExtractError(null);
      cancelActiveReadback();
      confirmedDraftIdRef.current = null;
      correctionRecordIdRef.current = record.id;
      dispatch({ type: 'START_CORRECTION', record });
      setSyncNotice(
        `Loaded failed record "${record.childName}" (${record.id}) into the form. Edit a field and confirm to re-queue.`
      );
    },
    [abortInFlightAiExtract, cancelActiveReadback]
  );

  const handleCancelCorrection = useCallback(() => {
    if (workflowRef.current.status === 'saving') {
      return;
    }
    abortInFlightAiExtract();
    setAiExtractNotice(null);
    setAiExtractError(null);
    cancelActiveReadback();
    confirmedDraftIdRef.current = null;
    correctionRecordIdRef.current = null;
    setUpdateNotice(null);
    dispatch({ type: 'CANCEL_CORRECTION', draftId: createDraftId() });
    setSyncNotice('Correction cancelled. Returned to a fresh draft.');
  }, [abortInFlightAiExtract, cancelActiveReadback]);

  const handleReloadAndRestartCorrection = useCallback(() => {
    void (async () => {
      const current = workflowRef.current;
      if (current.status === 'saving') {
        return;
      }
      abortInFlightAiExtract();
      setAiExtractNotice(null);
      setAiExtractError(null);
      const targetId = current.correctionTarget?.recordId ?? current.draftId;
      cancelActiveReadback();
      confirmedDraftIdRef.current = null;

      try {
        const latest = await getKaryaLoopDb().records.get(targetId);
        await refreshLocalRecords();
        if (!mountedRef.current) {
          return;
        }

        if (
          latest &&
          latest.syncStatus === 'sync_failed' &&
          latest.syncRetryable === false
        ) {
          correctionRecordIdRef.current = latest.id;
          dispatch({ type: 'START_CORRECTION', record: latest });
          setSyncNotice(
            `Reloaded latest stored version of "${latest.childName}" (${latest.id}). Edit a field and confirm again.`
          );
          return;
        }

        correctionRecordIdRef.current = null;
        dispatch({ type: 'CANCEL_CORRECTION', draftId: createDraftId() });
        setSyncNotice(
          latest
            ? `Record "${latest.childName}" (${latest.id}) is now "${latest.syncStatus}" in local storage and no longer awaits manual correction.`
            : `Record (${targetId}) was deleted from local storage. Returned to a fresh draft.`
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : formatStorageError(err);
        if (mountedRef.current) {
          setLocalStorageStatus('error');
          setLocalStorageError(message);
        }
      }
    })();
  }, [cancelActiveReadback, refreshLocalRecords]);

  const handleFilterChange = useCallback((nextFilters: RecordsFilterState) => {
    setRecordsFilter(nextFilters);
    setExportNotice(null);
  }, []);

  const handleResetFilters = useCallback(() => {
    setRecordsFilter(INITIAL_RECORDS_FILTER);
    setExportNotice(null);
  }, []);

  const handlePrintRegister = useCallback(() => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      setExportNotice(
        `Prepared A4 printable register (${filteredRecords.length} of ${localRecords.length} record(s)).`
      );
      window.print();
    } else {
      setExportNotice('Browser printing is unavailable in this environment.');
    }
  }, [filteredRecords.length, localRecords.length]);

  const handleExportCsv = useCallback(
    (scope: 'all' | 'filtered') => {
      const targetRecords = scope === 'filtered' ? filteredRecords : localRecords;
      const { csvContent, rowCount } = buildGrowthRecordsCsv(targetRecords);
      const filename = formatCsvFilename(new Date());
      const downloaded = triggerCsvBrowserDownload(csvContent, filename);
      if (downloaded) {
        setExportNotice(
          `Exported ${filename} (${rowCount} record(s), UTF-8 BOM CSV).`
        );
      } else {
        setExportNotice(
          `Prepared ${filename} (${rowCount} record(s)), but browser download APIs are unavailable.`
        );
      }
    },
    [filteredRecords, localRecords]
  );

  const handleActivateAppUpdate = useCallback(() => {
    const result = activateWaitingServiceWorker({
      waitingWorker: waitingSwWorker,
      workflowState: workflowRef.current,
      userConfirmedAction: true,
      markUserRequestedReload: () => {
        userRequestedUpdateRef.current = true;
      }
    });
    if (!result.activated && result.reason === 'active_draft_blocked') {
      setUpdateNotice(t.pwa.updateBlockedDraftNotice);
    }
  }, [waitingSwWorker, t.pwa.updateBlockedDraftNotice]);

  const handleDismissAppUpdate = useCallback(() => {
    setUpdatePromptDismissed(true);
    setUpdateNotice(t.pwa.dismissedNotice);
  }, [t.pwa.dismissedNotice]);

  const isReadOnlyOrSaving =
    workflowState.status === 'saving' ||
    workflowState.status === 'saved_local' ||
    (workflowState.status === 'save_error' &&
      workflowState.saveErrorCode === 'STALE_CORRECTION');

  return (
    <main className="app-shell">
      <div className="screen-only">
        <a className="skip-link" href="#main-entry-workspace">
          {t.app.skipToMain}
        </a>

        <header className="hero-card">
          <div className="hero-top-row">
            <span className="pill-badge">{t.app.badge}</span>
            <nav className="ui-lang-bar" aria-label={t.app.uiLanguageLabel}>
              {UI_LANGUAGE_OPTIONS.map((opt) => {
                const active = uiLanguage === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    lang={opt.code}
                    className={`ui-lang-btn ${active ? 'ui-lang-btn-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => setUiLanguage(opt.code)}
                  >
                    {opt.nativeLabel}
                  </button>
                );
              })}
            </nav>
          </div>
          <h1>{t.app.title}</h1>
          <p className="tagline">{t.app.tagline}</p>
          <p className="subtitle">{t.app.subtitle}</p>
          <p className="field-hint">{t.app.uiLanguageHint}</p>
        </header>

        {waitingSwWorker && !updatePromptDismissed && (
          <section
            className="pwa-update-banner"
            role="region"
            aria-label={t.pwa.regionLabel}
          >
            <strong>{t.pwa.updateReadyTitle}</strong>
            <p className="banner-subtext">{t.pwa.updateReadyBody}</p>
            {isDraftBlockingUpdate && (
              <p className="warning-banner" role="alert">
                {t.pwa.updateBlockedDraftNotice}
              </p>
            )}
            <div className="action-row">
              <button
                type="button"
                className="btn-primary"
                disabled={isDraftBlockingUpdate}
                onClick={handleActivateAppUpdate}
              >
                {t.pwa.reloadNowBtn}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={handleDismissAppUpdate}
              >
                {t.pwa.laterBtn}
              </button>
            </div>
          </section>
        )}

        {waitingSwWorker && updatePromptDismissed && updateNotice && (
          <div className="info-banner pwa-deferred-strip" role="status" aria-live="polite">
            <span>{updateNotice}</span>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setUpdatePromptDismissed(false)}
            >
              {t.pwa.showUpdateBtn}
            </button>
          </div>
        )}

        <section className="notice-banner" role="note" aria-label={t.app.disclaimerTitle}>
          <strong>{t.app.disclaimerTitle}</strong>
          <span>{t.app.disclaimerBody}</span>
        </section>

        <SummaryStrip
          records={localRecords}
          queueCounts={queueCounts}
          localStorageStatus={localStorageStatus}
          t={t.summary}
        />

        <SystemReadinessCard
          apiStatus={apiStatus}
          health={health}
          healthError={healthError}
          browserOnline={browserOnline}
          localStorageStatus={localStorageStatus}
          queueCounts={queueCounts}
          localStorageError={localStorageError}
          isSyncing={isSyncing}
          isWakingServer={isWakingServer}
          lastSyncSummary={lastSyncSummary}
          syncNotice={syncNotice}
          t={t.readiness}
          onRefresh={() => {
            void checkHealth();
            void refreshLocalRecords();
          }}
          onSyncNow={() => {
            void runSync('manual');
          }}
        />

        <div id="main-entry-workspace" tabIndex={-1} className="workspace-stack">
          <TypedTranscriptPanel
            language={workflowState.language}
            draftId={workflowState.draftId}
            browserOnline={browserOnline}
            apiStatus={apiStatus}
            health={health}
            rawTranscript={workflowState.rawTranscript}
            transcriptError={workflowState.errors.rawTranscript}
            transcriptSubmitted={workflowState.transcriptSubmitted}
            parsedResult={workflowState.parsedResult}
            llmSuggestionMeta={workflowState.llmSuggestionMeta}
            extractionConflicts={workflowState.extractionConflicts}
            isAiExtracting={isAiExtracting}
            aiExtractNotice={aiExtractNotice}
            aiExtractError={aiExtractError}
            disabled={isReadOnlyOrSaving}
            t={t.transcript}
            voiceT={t.voice}
            samplesT={t.samples}
            onLanguageChange={handleLanguageChange}
            onTranscriptChange={handleTranscriptChange}
            onExtractFields={handleExtractFields}
            onExtractWithAi={handleExtractWithLlm}
            onFinalVoiceTranscript={handleFinalVoiceTranscript}
            onUseSampleClip={handleUseSampleClip}
          />

          <GrowthEntryForm
            formValues={workflowState.formValues}
            errors={workflowState.errors}
            status={workflowState.status}
            saveErrorCode={workflowState.saveErrorCode}
            correctionTarget={workflowState.correctionTarget}
            demoReviewRequested={workflowState.demoReviewRequested}
            priorReviewCleared={workflowState.priorReviewCleared}
            rejectionNote={workflowState.rejectionNote}
            extractionConflicts={workflowState.extractionConflicts}
            t={t.form}
            onFieldChange={handleFieldChange}
            onAgeUnitChange={handleAgeUnitChange}
            onDemoReviewToggle={handleDemoReviewToggle}
            onSubmitReview={handleSubmitReview}
            onClearDraft={handleClearDraft}
            onCancelCorrection={handleCancelCorrection}
          />

          <DraftReviewCard
            state={workflowState}
            t={t.review}
            confirmT={t.confirm}
            formT={t.form}
            onReplayReadback={handleReplayReadback}
            onSkipReadback={handleSkipReadback}
            onConfirm={handleConfirmDraft}
            onReject={handleRejectConfirmation}
            onRetrySave={handleRetrySave}
            onEditFromSaveError={handleEditFromSaveError}
            onReloadCorrection={handleReloadAndRestartCorrection}
            onCancelCorrection={handleCancelCorrection}
            onClearDraft={handleClearDraft}
          />
        </div>

        <LocalRecordsCard
          records={localRecords}
          filteredRecords={filteredRecords}
          filters={recordsFilter}
          filterSummary={filterSummary}
          queueCounts={queueCounts}
          localStorageStatus={localStorageStatus}
          localStorageError={localStorageError}
          exportNotice={exportNotice}
          activeCorrectionId={workflowState.correctionTarget?.recordId ?? null}
          isSavingDraft={workflowState.status === 'saving'}
          t={t.records}
          queueLabels={t.readiness}
          onFilterChange={handleFilterChange}
          onResetFilters={handleResetFilters}
          onPrintRegister={handlePrintRegister}
          onExportCsv={handleExportCsv}
          onStartCorrection={handleStartCorrection}
        />
      </div>

      <PrintableRegister model={printRegisterModel} />
    </main>
  );
}
