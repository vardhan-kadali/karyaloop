import type { AppLanguage, GrowthFieldKey } from '../types/growth';

export interface AppUiTranslations {
  localeCode: AppLanguage;
  localeNativeName: string;
  app: {
    skipToMain: string;
    uiLanguageLabel: string;
    uiLanguageHint: string;
    badge: string;
    title: string;
    tagline: string;
    subtitle: string;
    disclaimerTitle: string;
    disclaimerBody: string;
  };
  pwa: {
    regionLabel: string;
    updateReadyTitle: string;
    updateReadyBody: string;
    updateBlockedDraftNotice: string;
    reloadNowBtn: string;
    showUpdateBtn: string;
    laterBtn: string;
    dismissedNotice: string;
  };
  summary: {
    regionLabel: string;
    heading: string;
    totalSaved: string;
    pendingSync: string;
    syncFailed: string;
    demoAlerts: string;
    demoAlertsHint: string;
    checkingValue: string;
  };
  readiness: {
    heading: string;
    ariaLabel: string;
    syncNowBtn: string;
    syncingBtn: string;
    refreshBtn: string;
    browserNetworkLabel: string;
    onlineHint: string;
    offlineHint: string;
    localDbLabel: string;
    checkingDb: string;
    unavailableDb: string;
    savedCountSuffix: string;
    backendApiLabel: string;
    reachable: string;
    unreachable: string;
    checking: string;
    serverStoreLabel: string;
    serverOffline: string;
    storeError: string;
    storedSuffix: string;
    queueBreakdownLabel: string;
    pending: string;
    syncing: string;
    synced: string;
    retryableFailed: string;
    actionRequired: string;
    optionalLlmLabel: string;
    llmKeyNotSet: string;
    llmConfigured: string;
    llmChecking: string;
    llmUnavailable: string;
    syncInProgressBanner: string;
    wakingServerBanner: string;
    footnote: string;
    healthErrorPrefix: string;
  };
  transcript: {
    heading: string;
    modeBadge: string;
    hint: string;
    voiceLocaleLegend: string;
    voiceLocaleAria: string;
    languageOptions: Record<AppLanguage, string>;
    inputLabel: string;
    placeholder: string;
    charactersLabel: string;
    extractOfflineBtn: string;
    extractAiBtn: string;
    extractAiLoadingBtn: string;
    aiStatusPrefix: string;
    aiKeyNotSetNotice: string;
    aiOfflineNotice: string;
    aiConfiguredNotice: string;
    aiSuggestionTitle: string;
    aiSuggestionNote: string;
    extractedSummarySuffix: string;
    unassignedPrefix: string;
    conflictsNotice: string;
  };
  voice: {
    startMic: string;
    stopMic: string;
    startingMic: string;
    stoppingMic: string;
    statusListening: string;
    statusStarting: string;
    statusStopping: string;
    statusDenied: string;
    statusError: string;
    statusUnsupported: string;
    statusReady: string;
    privacyPrefix: string;
    privacyBody: string;
    privacyOfflineFallback: string;
    offlineWarning: string;
    interimLabel: string;
  };
  samples: {
    heading: string;
    hint: string;
    useTranscriptBtn: string;
    unsupportedAudio: string;
  };
  form: {
    heading: string;
    staleSnapshotPill: string;
    correctionModePill: string;
    readOnlyPill: string;
    draftOnlyPill: string;
    correctingPrefix: string;
    cancelCorrectionBtn: string;
    savedReadOnlyNote: string;
    priorReviewClearedNote: string;
    conflictsTitle: string;
    errorSummaryPrefix: string;
    errorSummarySuffix: string;
    childNameLabel: string;
    childNameHint: string;
    ageLegend: string;
    ageUnitAria: string;
    months: string;
    years: string;
    ageValueLabel: string;
    canonicalAgePrefix: string;
    monthsHint: string;
    yearsHint: string;
    weightLabel: string;
    weightHint: string;
    heightLabel: string;
    heightHint: string;
    demoToggleTitle: string;
    demoToggleTag: string;
    demoToggleHint: string;
    submitReviewBtn: string;
    savingLocallyBtn: string;
    startNewDraftBtn: string;
    clearDraftBtn: string;
    validationLabels: Record<GrowthFieldKey | 'rawTranscript', string>;
  };
  review: {
    heading: string;
    savedLocalBadge: string;
    saveErrorBadge: string;
    savingBadge: string;
    confirmedUnsavedBadge: string;
    awaitingConfirmBadge: string;
    speakingReadbackBadge: string;
    validatedUnconfirmedBadge: string;
    needsReviewBadge: string;
    idleBadge: string;
    separationSaved: string;
    separationStale: string;
    separationSaveFailed: string;
    separationConfirmedUnsaved: string;
    separationDefault: string;
    separationFootnote: string;
    nextDraftUuid: string;
    correctionUuid: string;
    draftUuid: string;
    inputModeLang: string;
    confirmStatusLabel: string;
    persistenceStatusLabel: string;
    diagnosticsHeadingOffline: string;
    diagnosticsHeadingAi: string;
    parserSourceLabel: string;
    parserSourceOffline: string;
    parserSourceAi: string;
    detectedLangConfidence: string;
    unassignedLabel: string;
    warningsTitle: string;
    persistedSummaryHeading: string;
    validatedSummaryHeading: string;
    notSavedLocally: string;
    childName: string;
    canonicalAge: string;
    weight: string;
    height: string;
    typedTranscript: string;
    noTranscript: string;
    demoMarker: string;
    currentNotePrefix: string;
    missingFieldsPrefix: string;
    readyToStageHint: string;
  };
  confirm: {
    heading: string;
    spokenSummaryPrefix: string;
    speakingNote: string;
    skipReadbackBtn: string;
    cancelEditBtn: string;
    awaitingPromptPrefix: string;
    yesTapBtn: string;
    noTapBtn: string;
    startVoiceConfirm: string;
    stopVoiceConfirm: string;
    startingVoiceConfirm: string;
    stoppingVoiceConfirm: string;
    replayReadbackBtn: string;
    confirmInterimLabel: string;
    confirmedUnsavedTitle: string;
    savingTitle: string;
    savedLocalTitle: string;
    staleErrorTitle: string;
    saveErrorTitle: string;
    reloadCorrectionBtn: string;
    retrySaveBtn: string;
    editSaveErrorBtn: string;
    startNewDraftBtn: string;
    phraseHints: Record<AppLanguage, string>;
  };
  records: {
    heading: string;
    loadingBadge: string;
    errorBadge: string;
    offlineFootnote: string;
    searchLabel: string;
    searchPlaceholder: string;
    clearSearchBtn: string;
    quickTabs: Record<'all' | 'pending_sync' | 'synced' | 'sync_failed' | 'demo_alert', string>;
    languageFilterLabel: string;
    allLanguages: string;
    syncStatusFilterLabel: string;
    allSyncStates: string;
    screeningFilterLabel: string;
    allScreeningStates: string;
    screeningDemoReview: string;
    screeningDemoOk: string;
    screeningUnscreened: string;
    dateFromLabel: string;
    dateToLabel: string;
    printBtn: string;
    exportFilteredBtn: string;
    exportAllBtn: string;
    exportCsvBtn: string;
    clearFiltersBtn: string;
    showingPrefix: string;
    showingOf: string;
    storedRecordsLabel: string;
    noRecordsYet: string;
    noMatchingRecords: string;
    resetFiltersBtn: string;
    ageLabel: string;
    weightHeightLabel: string;
    confirmationLabel: string;
    sourceLangLabel: string;
    retriesLabel: string;
    syncedAtLabel: string;
    notSyncedYet: string;
    timestampsUuidLabel: string;
    screeningNoticeLabel: string;
    nonRetryableTitle: string;
    retryableTitle: string;
    correctFailedBtn: string;
    editingInFormBtn: string;
    syncStatusLabels: Record<'pending_sync' | 'syncing' | 'synced' | 'sync_failed', string>;
  };
}

export const UI_LANGUAGE_OPTIONS: ReadonlyArray<{ code: AppLanguage; nativeLabel: string }> = [
  { code: 'en', nativeLabel: 'English' },
  { code: 'te', nativeLabel: 'తెలుగు' },
  { code: 'hi', nativeLabel: 'हिन्दी' }
];

export const UI_TRANSLATIONS: Record<AppLanguage, AppUiTranslations> = {
  en: {
    localeCode: 'en',
    localeNativeName: 'English',
    app: {
      skipToMain: 'Skip to main entry workspace',
      uiLanguageLabel: 'Interface Language',
      uiLanguageHint: 'Switches screen labels only; keeps active draft and voice locale intact.',
      badge: 'M9 OFFLINE PWA, i18N & OPTIONAL AI',
      title: 'KaryaLoop',
      tagline: '“Speak once. Works offline. Syncs later.”',
      subtitle: 'Voice-first, offline-first child growth entry prototype for Anganwadi workers.',
      disclaimerTitle: 'SYNTHETIC DEMO PROTOTYPE ONLY — DEMO ONLY — NOT FOR CLINICAL USE',
      disclaimerBody: "Do not enter real children's personal data (PII) or clinical health records."
    },
    pwa: {
      regionLabel: 'Application Update Notification',
      updateReadyTitle: 'A new KaryaLoop version is ready offline.',
      updateReadyBody:
        'Reload when convenient to activate the cached update. Stored IndexedDB records stay preserved.',
      updateBlockedDraftNotice:
        'Update activation and reload are blocked while an active or unconfirmed draft exists. Confirm & save or clear the draft above first.',
      reloadNowBtn: 'Reload to Update',
      showUpdateBtn: 'Show Update',
      laterBtn: 'Later',
      dismissedNotice: 'Update deferred — your active draft remains safe.'
    },
    summary: {
      regionLabel: 'Local Records Summary',
      heading: 'Local Records Summary',
      totalSaved: 'Total Saved',
      pendingSync: 'Pending Sync',
      syncFailed: 'Sync Failed',
      demoAlerts: 'DEMO Alerts',
      demoAlertsHint: 'DEMO ONLY — NOT FOR CLINICAL USE',
      checkingValue: '—'
    },
    readiness: {
      heading: 'System Readiness & Sync Queue',
      ariaLabel: 'System Status',
      syncNowBtn: 'Sync Now',
      syncingBtn: 'Syncing...',
      refreshBtn: 'Refresh',
      browserNetworkLabel: 'Browser Network (Advisory)',
      onlineHint: 'Online hint',
      offlineHint: 'Offline hint',
      localDbLabel: 'Local IndexedDB (M5)',
      checkingDb: 'Checking IndexedDB...',
      unavailableDb: 'Unavailable / Error',
      savedCountSuffix: 'saved',
      backendApiLabel: 'Backend API (/api/health)',
      reachable: 'Reachable',
      unreachable: 'Unreachable',
      checking: 'Checking...',
      serverStoreLabel: 'Server Sync Store (M6)',
      serverOffline: 'Offline / API unreachable',
      storeError: 'Store error',
      storedSuffix: 'stored',
      queueBreakdownLabel: 'Local Queue Breakdown',
      pending: 'Pending',
      syncing: 'Syncing',
      synced: 'Synced',
      retryableFailed: 'Retryable Failed',
      actionRequired: 'Action Required',
      optionalLlmLabel: 'Optional AI / LLM (/api/extract)',
      llmKeyNotSet: 'key not set',
      llmConfigured: 'Configured (server-side)',
      llmChecking: 'Checking...',
      llmUnavailable: 'Offline (key not set / unreachable)',
      syncInProgressBanner: 'Syncing pending local records to Express POST /api/sync...',
      wakingServerBanner:
        'Waking cloud sync server (free-tier cold starts can take up to ~60s). Local offline entry and storage stay active.',
      footnote:
        '/api/health probes local Express reachability only and does not imply public internet access. Confirmed drafts persist offline in KaryaLoopDB as pending_sync and sync idempotently to POST /api/sync.',
      healthErrorPrefix: 'Backend probe unreachable'
    },
    transcript: {
      heading: '1. Voice, Sample Clips & Typed Note',
      modeBadge: 'Offline Rule-Based Parser Primary',
      hint:
        'Select voice locale and dictate via browser mic, play an offline sample clip, or type below. Local rule-based extraction works 100% offline and always lands in needs_review.',
      voiceLocaleLegend: 'Voice Locale & Entry Language',
      voiceLocaleAria: 'Select voice and entry language',
      languageOptions: {
        en: 'English (en-IN)',
        te: 'Telugu (te-IN)',
        hi: 'Hindi (hi-IN)'
      },
      inputLabel: 'Transcript / Typed Note (Offline Fallback)',
      placeholder: 'Speak above or type here: Demo Ananya రెండున్నర years పదకొండున్నర kg నూట ఇరవై cm',
      charactersLabel: 'characters',
      extractOfflineBtn: 'Extract Fields (Offline Parser)',
      extractAiBtn: 'Try Optional AI Extract (Online)',
      extractAiLoadingBtn: 'Requesting Optional AI...',
      aiStatusPrefix: 'Optional LLM status:',
      aiKeyNotSetNotice:
        'Optional AI extraction unavailable: key not set. Local rule-based parser remains active offline.',
      aiOfflineNotice:
        'Backend /api/extract is unreachable while offline. Use the primary Offline Parser above.',
      aiConfiguredNotice:
        'Optional server LLM is configured. Results are advisory suggestions only and never confirm or save.',
      aiSuggestionTitle: 'Optional AI Suggestion (Review Required — Not Confirmed or Saved)',
      aiSuggestionNote:
        'Verify every AI-filled value against your original note above. Multi-word verbal compound numbers may require review or running the deterministic Offline Parser instead.',
      extractedSummarySuffix: 'fields — review below before staging.',
      unassignedPrefix: 'Unassigned numbers (never auto-assigned):',
      conflictsNotice:
        'Existing manual or corrected field values were preserved where parser output conflicted; verify fields below.'
    },
    voice: {
      startMic: 'Start Mic',
      stopMic: 'Stop Mic',
      startingMic: 'Starting Mic...',
      stoppingMic: 'Stopping Mic...',
      statusListening: 'Listening in',
      statusStarting: 'Starting mic',
      statusStopping: 'Finishing speech capture...',
      statusDenied: 'Microphone permission denied',
      statusError: 'Voice capture stopped with an issue',
      statusUnsupported: 'Browser SpeechRecognition unsupported',
      statusReady: 'Ready',
      privacyPrefix: 'Privacy & Network Note:',
      privacyBody:
        'KaryaLoop does not record or upload audio. Browser Web Speech recognition streams microphone audio to your browser vendor cloud service and usually requires internet (unlike local /api/health).',
      privacyOfflineFallback: 'Typed input and sample transcripts remain available offline.',
      offlineWarning:
        'Browser network hint is offline — live cloud SpeechRecognition may fail. Use bundled sample clips or typed entry below (100% offline).',
      interimLabel: 'Interim Speech (not yet finalized or parsed):'
    },
    samples: {
      heading: 'Offline Sample Voice Clips (Demo Fallback)',
      hint: 'Play synthesized audio clips locally and tap Use Transcript to test Telugu, Hindi, or English parsing without a mic.',
      useTranscriptBtn: 'Use Transcript',
      unsupportedAudio: 'Your browser does not support audio playback.'
    },
    form: {
      heading: '2. Child Growth Entry Form',
      staleSnapshotPill: 'Stale Snapshot Lock',
      correctionModePill: 'Correction Mode',
      readOnlyPill: 'Read-Only',
      draftOnlyPill: 'Draft Only',
      correctingPrefix: 'Correcting Failed Record',
      cancelCorrectionBtn: 'Cancel Correction',
      savedReadOnlyNote: 'Saved record is read-only. Tap Start New Draft below to enter another synthetic child record.',
      priorReviewClearedNote:
        'Draft edited — previous staged review or confirmation status was cleared. Review fields again before read-back.',
      conflictsTitle: 'Manual field conflicts preserved for review:',
      errorSummaryPrefix: 'Please fix',
      errorSummarySuffix: 'validation issue(s) before reviewing this draft:',
      childNameLabel: 'Child Name (Synthetic Demo Only)',
      childNameHint: "1–80 characters. Never enter real children's names or PII.",
      ageLegend: 'Child Age',
      ageUnitAria: 'Age unit',
      months: 'Months',
      years: 'Years',
      ageValueLabel: 'Age Value',
      canonicalAgePrefix: 'Canonical age',
      monthsHint: 'Allowed range: greater than 0 up to 240 months.',
      yearsHint: 'Allowed range: greater than 0 up to 20 years (converted to 1–240 months).',
      weightLabel: 'Weight (kg)',
      weightHint: 'Positive number up to 100 kg.',
      heightLabel: 'Height (cm)',
      heightHint: 'Positive number up to 220 cm.',
      demoToggleTitle: 'Mark for Demo Review',
      demoToggleTag: '(M7 Synthetic UI Alert)',
      demoToggleHint:
        'DEMO ONLY — NOT FOR CLINICAL USE. Defaults off (demo_ok); enabling flags demo_review purely to demonstrate the non-blocking alert UI. Never uses WHO standards, clinical classifications, or measurement cutoffs.',
      submitReviewBtn: 'Review & Read Back Draft',
      savingLocallyBtn: 'Saving Locally...',
      startNewDraftBtn: 'Start New Draft',
      clearDraftBtn: 'Clear Draft',
      validationLabels: {
        childName: 'Child Name',
        ageMonths: 'Age',
        weightKg: 'Weight (kg)',
        heightCm: 'Height (cm)',
        rawTranscript: 'Typed Transcript'
      }
    },
    review: {
      heading: '3. Review, Read-Back & Local Save',
      savedLocalBadge: 'Saved Locally — Pending Sync (Read-Only)',
      saveErrorBadge: 'Local Save Failed — Not Saved',
      savingBadge: 'Saving Locally...',
      confirmedUnsavedBadge: 'CONFIRMED — NOT SAVED',
      awaitingConfirmBadge: 'Awaiting Explicit Confirmation',
      speakingReadbackBadge: 'Speaking Read-Back',
      validatedUnconfirmedBadge: 'Draft Validated — Unconfirmed & Unsaved',
      needsReviewBadge: 'Needs Review — Editing Draft',
      idleBadge: 'Idle — Empty Draft',
      separationSaved: 'SAVED LOCALLY TO INDEXEDDB (READ-ONLY — QUEUED FOR SYNC)',
      separationStale: 'STALE CORRECTION SNAPSHOT — RELOAD REQUIRED',
      separationSaveFailed: 'INDEXEDDB SAVE FAILED — DRAFT NOT SAVED',
      separationConfirmedUnsaved: 'CONFIRMED — NOT SAVED YET',
      separationDefault: 'UNCONFIRMED DRAFT — NOT SAVED UNTIL EXPLICIT CONFIRMATION',
      separationFootnote:
        'Confirmed drafts persist offline into browser KaryaLoopDB (IndexedDB) as pending_sync and sync to Express POST /api/sync when reachable.',
      nextDraftUuid: 'Next Draft UUID',
      correctionUuid: 'Correction Record UUID',
      draftUuid: 'Draft UUID',
      inputModeLang: 'Input Mode & Language',
      confirmStatusLabel: 'Confirmation Status',
      persistenceStatusLabel: 'Persistence Status',
      diagnosticsHeadingOffline: 'Parser Diagnostics (Local Rule-Based Only)',
      diagnosticsHeadingAi: 'Parser Diagnostics (Optional AI Suggestion — Review Only)',
      parserSourceLabel: 'Parser Source',
      parserSourceOffline: 'rule_based (Offline Deterministic)',
      parserSourceAi: 'llm_optional (Review-Only Suggestion)',
      detectedLangConfidence: 'Detected Language & Confidence',
      unassignedLabel: 'Unassigned Numbers (Never Auto-Assigned)',
      warningsTitle: 'Parser Warnings / Review Notes:',
      persistedSummaryHeading: 'Persisted Synthetic Record Summary (Read-Only)',
      validatedSummaryHeading: 'Validated Draft Summary (Read-Back, Confirmation & Save)',
      notSavedLocally: 'Not saved locally',
      childName: 'Child Name',
      canonicalAge: 'Canonical Age',
      weight: 'Weight',
      height: 'Height',
      typedTranscript: 'Typed Transcript',
      noTranscript: 'None (entered directly via form)',
      demoMarker: 'Demo Marker',
      currentNotePrefix: 'Current Typed Note:',
      missingFieldsPrefix: 'Missing required fields:',
      readyToStageHint:
        'Review all 4 fields above and click Review & Read Back Draft to validate, hear read-back, and explicitly confirm.'
    },
    confirm: {
      heading: 'Read-Back & Explicit Confirmation',
      spokenSummaryPrefix: 'Spoken Summary Text',
      speakingNote:
        'Speaking read-back... Voice confirmation unlocks after speech ends plus 350ms cooldown to prevent echo.',
      skipReadbackBtn: 'Skip Read-Back → Confirm',
      cancelEditBtn: 'No — Cancel & Edit',
      awaitingPromptPrefix: 'Tap Yes to confirm or No to edit:',
      yesTapBtn: 'Yes — Confirm (Avunu / Haan)',
      noTapBtn: 'No — Reject & Edit (Kaadu / Nahi)',
      startVoiceConfirm: 'Start Voice Confirmation',
      stopVoiceConfirm: 'Stop Voice Confirmation',
      startingVoiceConfirm: 'Starting Voice Confirmation...',
      stoppingVoiceConfirm: 'Stopping Confirmation Mic...',
      replayReadbackBtn: 'Replay Read-Back',
      confirmInterimLabel: 'Confirmation Interim (waiting for final utterance):',
      confirmedUnsavedTitle: 'CONFIRMED — NOT SAVED',
      savingTitle: 'Saving confirmed record to KaryaLoopDB (IndexedDB)...',
      savedLocalTitle: 'SAVED LOCALLY (PENDING SYNC — READ-ONLY)',
      staleErrorTitle: 'Stale Record Conflict — Cannot Save Outdated Snapshot',
      saveErrorTitle: 'Local Save Failed — Record NOT Saved',
      reloadCorrectionBtn: 'Reload Latest & Restart Correction',
      retrySaveBtn: 'Retry Save (Keep Confirmation)',
      editSaveErrorBtn: 'Edit Draft Fields (Clears Confirmation)',
      startNewDraftBtn: 'Start New Draft',
      phraseHints: {
        en: 'Say exact "Yes" / "Confirm" or "No" / "Cancel"',
        te: 'Say exact "Avunu" / "అవును" or "Kaadu" / "కాదు"',
        hi: 'Say exact "Haan" / "हाँ" or "Nahi" / "नहीं"'
      }
    },
    records: {
      heading: '4. Offline Local Records (KaryaLoopDB)',
      loadingBadge: 'Loading IndexedDB...',
      errorBadge: 'IndexedDB Error',
      offlineFootnote:
        'Synthetic demo records saved in browser IndexedDB (KaryaLoopDB). Search, filter, A4 register printing, and UTF-8 CSV export work 100% offline with zero network access and never modify stored records.',
      searchLabel: 'Search Local Records (Offline)',
      searchPlaceholder: 'Name, ID, age, language, transcript, or YYYY-MM-DD',
      clearSearchBtn: 'Clear',
      quickTabs: {
        all: 'All',
        pending_sync: 'Pending Sync',
        synced: 'Synced',
        sync_failed: 'Sync Failed',
        demo_alert: 'Demo Alert'
      },
      languageFilterLabel: 'Language',
      allLanguages: 'All Languages',
      syncStatusFilterLabel: 'Sync Status',
      allSyncStates: 'All Sync States',
      screeningFilterLabel: 'DEMO Screening',
      allScreeningStates: 'All DEMO States',
      screeningDemoReview: 'DEMO Alert (demo_review)',
      screeningDemoOk: 'DEMO Clear (demo_ok)',
      screeningUnscreened: 'Legacy Unscreened',
      dateFromLabel: 'Entry Date From (UTC)',
      dateToLabel: 'Entry Date To (UTC)',
      printBtn: 'Print Register',
      exportFilteredBtn: 'Export Filtered CSV',
      exportAllBtn: 'Export All CSV',
      exportCsvBtn: 'Export CSV',
      clearFiltersBtn: 'Clear Filters',
      showingPrefix: 'Showing',
      showingOf: 'of',
      storedRecordsLabel: 'stored record(s)',
      noRecordsYet:
        'No confirmed records saved locally yet. Confirm a validated synthetic draft above to persist it offline.',
      noMatchingRecords:
        'No saved records match your current search or filter selection. Stored records remain safe in IndexedDB.',
      resetFiltersBtn: 'Reset Search & Filters',
      ageLabel: 'Age',
      weightHeightLabel: 'Weight / Height',
      confirmationLabel: 'Confirmation Provenance',
      sourceLangLabel: 'Source & Language',
      retriesLabel: 'Sync Retries',
      syncedAtLabel: 'Synced At (UTC)',
      notSyncedYet: 'Not synced yet',
      timestampsUuidLabel: 'Timestamps & Record UUID (UTC)',
      screeningNoticeLabel: 'Screening & Data Notice',
      nonRetryableTitle: 'Non-Retryable Failure — Correction Required',
      retryableTitle: 'Retryable Failure — Tap Sync Now to Retry',
      correctFailedBtn: 'Correct & Re-confirm Failed Record',
      editingInFormBtn: 'Editing in Form Above',
      syncStatusLabels: {
        pending_sync: 'Pending Sync',
        syncing: 'Syncing...',
        synced: 'Synced',
        sync_failed: 'Sync Failed'
      }
    }
  },
  te: {
    localeCode: 'te',
    localeNativeName: 'తెలుగు',
    app: {
      skipToMain: 'ప్రధాన నమోదు విభాగానికి వెళ్ళండి',
      uiLanguageLabel: 'యాప్ భాష',
      uiLanguageHint: 'తెర లేబుళ్ళను మాత్రమే మారుస్తుంది; డ్రాఫ్ట్ లేదా వాయిస్ భాషను మార్చదు.',
      badge: 'M9 ఆఫ్‌లైన్ PWA, తెలుగు/హిందీ/ఇంగ్లీష్ & ఐచ్ఛిక AI',
      title: 'KaryaLoop (కార్యలూప్)',
      tagline: '“ఒక్కసారి మాట్లాడండి. ఆఫ్‌లైన్‌లో పనిచేస్తుంది. తర్వాత సింక్ అవుతుంది.”',
      subtitle: 'అంగన్‌వాడీ కార్యకర్తల కోసం వాయిస్-ఫస్ట్, ఆఫ్‌లైన్-ఫస్ట్ శిశు వృద్ధి నమోదు నమూనా.',
      disclaimerTitle: 'నమూనా డేటా మాత్రమే — DEMO ONLY — NOT FOR CLINICAL USE',
      disclaimerBody: 'నిజమైన పిల్లల వ్యక్తిగత వివరాలు (PII) లేదా వైద్య రికార్డులు నమోదు చేయవద్దు.'
    },
    pwa: {
      regionLabel: 'యాప్ నవీకరణ సూచన',
      updateReadyTitle: 'కొత్త KaryaLoop వెర్షన్ ఆఫ్‌లైన్‌లో సిద్ధంగా ఉంది.',
      updateReadyBody:
        'నవీకరణను ప్రారంభించడానికి మీకు వీలైనప్పుడు రీలోడ్ చేయండి. సేవ్ చేసిన IndexedDB రికార్డులు సురక్షితంగా ఉంటాయి.',
      updateBlockedDraftNotice:
        'పూర్తికాని లేదా నిర్ధారించని డ్రాఫ్ట్ ఉన్నప్పుడు యాప్ అప్‌డేట్ మరియు రీలోడ్ నిరోధించబడుతుంది. ముందుగా పై డ్రాఫ్ట్‌ను సేవ్ చేయండి లేదా క్లియర్ చేయండి.',
      reloadNowBtn: 'అప్‌డేట్ కోసం రీలోడ్ చేయండి',
      showUpdateBtn: 'అప్‌డేట్ చూపించు',
      laterBtn: 'తర్వాత',
      dismissedNotice: 'అప్‌డేట్ వాయిదా వేయబడింది — మీ ప్రస్తుత డ్రాఫ్ట్ సురక్షితంగా ఉంది.'
    },
    summary: {
      regionLabel: 'స్థానిక రికార్డుల సారాంశం',
      heading: 'స్థానిక రికార్డుల సారాంశం',
      totalSaved: 'మొత్తం సేవ్ అయినవి',
      pendingSync: 'సింక్ పెండింగ్',
      syncFailed: 'సింక్ విఫలం',
      demoAlerts: 'DEMO అలర్ట్‌లు',
      demoAlertsHint: 'DEMO ONLY — NOT FOR CLINICAL USE',
      checkingValue: '—'
    },
    readiness: {
      heading: 'సిస్టమ్ స్థితి & సింక్ క్యూ',
      ariaLabel: 'సిస్టమ్ స్థితి',
      syncNowBtn: 'ఇప్పుడే సింక్ చేయండి',
      syncingBtn: 'సింక్ అవుతోంది...',
      refreshBtn: 'రిఫ్రెష్',
      browserNetworkLabel: 'బ్రౌజర్ నెట్‌వర్క్ (సూచన మాత్రమే)',
      onlineHint: 'ఆన్‌లైన్ సూచన',
      offlineHint: 'ఆఫ్‌లైన్ సూచన',
      localDbLabel: 'స్థానిక IndexedDB (M5)',
      checkingDb: 'IndexedDB తనిఖీ చేస్తోంది...',
      unavailableDb: 'అందుబాటులో లేదు / లోపం',
      savedCountSuffix: 'సేవ్ అయినవి',
      backendApiLabel: 'బ్యాకెండ్ API (/api/health)',
      reachable: 'అందుబాటులో ఉంది',
      unreachable: 'అందుబాటులో లేదు',
      checking: 'తనిఖీ చేస్తోంది...',
      serverStoreLabel: 'సర్వర్ సింక్ స్టోర్ (M6)',
      serverOffline: 'ఆఫ్‌లైన్ / API అందుబాటులో లేదు',
      storeError: 'స్టోర్ లోపం',
      storedSuffix: 'నిల్వ అయినవి',
      queueBreakdownLabel: 'స్థానిక క్యూ వివరాలు',
      pending: 'పెండింగ్',
      syncing: 'సింక్ అవుతోంది',
      synced: 'సింక్ అయింది',
      retryableFailed: 'మళ్ళీ ప్రయత్నించగల విఫలాలు',
      actionRequired: 'సవరణ అవసరం',
      optionalLlmLabel: 'ఐచ్ఛిక AI / LLM (/api/extract)',
      llmKeyNotSet: 'key not set',
      llmConfigured: 'కాన్ఫిగర్ అయింది (సర్వర్-వైపు)',
      llmChecking: 'తనిఖీ చేస్తోంది...',
      llmUnavailable: 'ఆఫ్‌లైన్ (key not set / అందుబాటులో లేదు)',
      syncInProgressBanner: 'పెండింగ్ రికార్డులను Express POST /api/sync కు పంపుతోంది...',
      wakingServerBanner:
        'క్లౌడ్ సింక్ సర్వర్ మేల్కొంటోంది (ఉచిత సర్వర్ ప్రారంభం ~60 సెకన్లు పట్టవచ్చు). ఆఫ్‌లైన్ నమోదు మరియు స్థానిక నిల్వ కొనసాగుతాయి.',
      footnote:
        '/api/health స్థానిక Express సర్వర్ అందుబాటును మాత్రమే తనిఖీ చేస్తుంది; ఇది ఇంటర్నెట్ రుజువు కాదు. నిర్ధారించిన రికార్డులు ఆఫ్‌లైన్‌లో KaryaLoopDB లో నిల్వ ఉంటాయి.',
      healthErrorPrefix: 'బ్యాకెండ్ తనిఖీ విఫలమైంది'
    },
    transcript: {
      heading: '1. వాయిస్, నమూనా క్లిప్‌లు & టైప్ నోట్',
      modeBadge: 'ఆఫ్‌లైన్ నియమ-ఆధారిత పార్సర్ (ప్రధానం)',
      hint:
        'భాషను ఎంచుకుని మైక్ ద్వారా మాట్లాడండి, నమూనా క్లిప్ ప్లే చేయండి లేదా కింద టైప్ చేయండి. ఆఫ్‌లైన్ పార్సర్ నెట్‌వర్క్ లేకుండానే పనిచేసి needs_review లో చూపిస్తుంది.',
      voiceLocaleLegend: 'వాయిస్ & ఎంట్రీ భాష',
      voiceLocaleAria: 'వాయిస్ మరియు ఎంట్రీ భాషను ఎంచుకోండి',
      languageOptions: {
        en: 'ఇంగ్లీష్ (en-IN)',
        te: 'తెలుగు (te-IN)',
        hi: 'హిందీ (hi-IN)'
      },
      inputLabel: 'ట్రాన్‌స్క్రిప్ట్ / టైప్ చేసిన నోట్ (ఆఫ్‌లైన్ మార్గం)',
      placeholder: 'పై మైక్‌తో చెప్పండి లేదా ఇక్కడ టైప్ చేయండి: Demo Ananya రెండున్నర years పదకొండున్నర kg నూట ఇరవై cm',
      charactersLabel: 'అక్షరాలు',
      extractOfflineBtn: 'వివరాలు వెలికితీయండి (ఆఫ్‌లైన్ పార్సర్)',
      extractAiBtn: 'ఐచ్ఛిక AI వెలికితీత (ఆన్‌లైన్)',
      extractAiLoadingBtn: 'AI సూచన తెస్తోంది...',
      aiStatusPrefix: 'ఐచ్ఛిక AI స్థితి:',
      aiKeyNotSetNotice:
        'ఐచ్ఛిక AI అందుబాటులో లేదు: key not set. ఆఫ్‌లైన్ నియమ-ఆధారిత పార్సర్ ప్రాథమికంగా కొనసాగుతుంది.',
      aiOfflineNotice:
        'ఆఫ్‌లైన్‌లో /api/extract అందుబాటులో లేదు. దయచేసి పై ఆఫ్‌లైన్ పార్సర్ బటన్‌ను ఉపయోగించండి.',
      aiConfiguredNotice:
        'సర్వర్ ఐచ్ఛిక AI సిద్ధంగా ఉంది. AI సూచనలు సమీక్ష కోసం మాత్రమే — నిర్ధారణ లేదా సేవ్ చేయవు.',
      aiSuggestionTitle: 'ఐచ్ఛిక AI సూచన (సమీక్ష తప్పనిసరి — ఇంకా నిర్ధారించలేదు / సేవ్ కాలేదు)',
      aiSuggestionNote:
        'పై ట్రాన్‌స్క్రిప్ట్‌తో ప్రతీ సంఖ్యను సరిచూసుకోండి. బహుళ-పద సంఖ్యల కోసం ఆఫ్‌లైన్ పార్సర్‌ను కూడా వాడవచ్చు.',
      extractedSummarySuffix: 'ఫీల్డులు వెలికితీయబడ్డాయి — కింద సరిచూసి కొనసాగండి.',
      unassignedPrefix: 'కేటాయించని సంఖ్యలు (స్వయంచాలకంగా ఉంచబడవు):',
      conflictsNotice:
        'మీరు చేతితో మార్చిన లేదా సవరించిన వివరాలు భద్రంగా ఉంచబడ్డాయి; దయచేసి కింద సరిచూడండి.'
    },
    voice: {
      startMic: 'మైక్ ప్రారంభించండి',
      stopMic: 'మైక్ ఆపండి',
      startingMic: 'మైక్ మొదలవుతోంది...',
      stoppingMic: 'మైక్ ఆగుతోంది...',
      statusListening: 'వినబడుతోంది',
      statusStarting: 'మైక్ మొదలవుతోంది',
      statusStopping: 'వాయిస్ పూర్తిచేస్తోంది...',
      statusDenied: 'మైక్ అనుమతి నిరాకరించబడింది',
      statusError: 'వాయిస్ క్యాప్చర్‌లో లోపం',
      statusUnsupported: 'బ్రౌజర్ SpeechRecognition మద్దతు లేదు',
      statusReady: 'సిద్ధం',
      privacyPrefix: 'గోప్యత & నెట్‌వర్క్ గమనిక:',
      privacyBody:
        'KaryaLoop ఆడియోను రికార్డ్ లేదా అప్‌లోడ్ చేయదు. బ్రౌజర్ Web Speech API బ్రౌజర్ క్లౌడ్ సేవను ఉపయోగిస్తుంది కాబట్టి ఇంటర్నెట్ అవసరం అవుతుంది (/api/health కంటే భిన్నం).',
      privacyOfflineFallback: 'టైపింగ్ మరియు నమూనా క్లిప్‌లు పూర్తిగా ఆఫ్‌లైన్‌లో పనిచేస్తాయి.',
      offlineWarning:
        'బ్రౌజర్ ఆఫ్‌లైన్ సూచనలో ఉంది — లైవ్ క్లౌడ్ SpeechRecognition పనిచేయకపోవచ్చు. కింద ఉన్న నమూనా క్లిప్‌లు లేదా టైపింగ్ వాడండి (100% ఆఫ్‌లైన్).',
      interimLabel: 'తాత్కాలిక మాట (ఇంకా ఖరారు కాలేదు):'
    },
    samples: {
      heading: 'ఆఫ్‌లైన్ నమూనా వాయిస్ క్లిప్‌లు (డెమో)',
      hint: 'మైక్ లేకుండానే తెలుగు, హిందీ, ఇంగ్లీష్ పరీక్షించడానికి ఆడియో వినండి మరియు Use Transcript నొక్కండి.',
      useTranscriptBtn: 'ట్రాన్‌స్క్రిప్ట్ వాడండి (Use Transcript)',
      unsupportedAudio: 'మీ బ్రౌజర్ ఆడియో ప్లేబ్యాక్‌కు మద్దతు ఇవ్వదు.'
    },
    form: {
      heading: '2. శిశు వృద్ధి నమోదు ఫారమ్',
      staleSnapshotPill: 'పాత స్నాప్‌షాట్ లాక్',
      correctionModePill: 'సవరణ మోడ్',
      readOnlyPill: 'చదవడానికి మాత్రమే',
      draftOnlyPill: 'డ్రాఫ్ట్ మాత్రమే',
      correctingPrefix: 'విఫలమైన రికార్డ్ సవరణ',
      cancelCorrectionBtn: 'సవరణ రద్దు చేయండి',
      savedReadOnlyNote: 'సేవ్ అయిన రికార్డ్ చదవడానికి మాత్రమే. కొత్త నమోదు కోసం కొత్త డ్రాఫ్ట్ ప్రారంభించండి.',
      priorReviewClearedNote:
        'డ్రాఫ్ట్ మార్చబడింది — మునుపటి సమీక్ష/నిర్ధారణ రద్దయింది. మళ్ళీ సరిచూసి చదివించండి.',
      conflictsTitle: 'చేతితో మార్చిన ఫీల్డ్‌లు భద్రంగా ఉంచబడ్డాయి:',
      errorSummaryPrefix: 'దయచేసి',
      errorSummarySuffix: 'లోపాలను సరిదిద్దండి:',
      childNameLabel: 'పిల్లల పేరు (నమూనా మాత్రమే)',
      childNameHint: '1–80 అక్షరాలు. నిజమైన పిల్లల పేర్లు లేదా వ్యక్తిగత వివరాలు రాయవద్దు.',
      ageLegend: 'శిశువు వయస్సు',
      ageUnitAria: 'వయస్సు ప్రమాణం',
      months: 'నెలలు',
      years: 'సంవత్సరాలు',
      ageValueLabel: 'వయస్సు సంఖ్య',
      canonicalAgePrefix: 'ప్రామాణిక వయస్సు (నెలల్లో)',
      monthsHint: '0 కంటే ఎక్కువ, 240 నెలల లోపు ఉండాలి.',
      yearsHint: '0 కంటే ఎక్కువ, 20 సంవత్సరాల లోపు ఉండాలి (1–240 నెలలుగా మారుతుంది).',
      weightLabel: 'బరువు (కిలోలు / kg)',
      weightHint: '0 కంటే ఎక్కువ, 100 kg లోపు సంఖ్య.',
      heightLabel: 'ఎత్తు (సెం.మీ / cm)',
      heightHint: '0 కంటే ఎక్కువ, 220 cm లోపు సంఖ్య.',
      demoToggleTitle: 'డెమో సమీక్షకు గుర్తు పెట్టండి',
      demoToggleTag: '(M7 నమూనా అలర్ట్)',
      demoToggleHint:
        'DEMO ONLY — NOT FOR CLINICAL USE. ఇది కేవలం నమూనా UI ప్రదర్శన మాత్రమే; WHO ప్రమాణాలు లేదా వైద్య నిర్ధారణలు లేవు.',
      submitReviewBtn: 'సమీక్షించండి & చదివి వినిపించండి',
      savingLocallyBtn: 'స్థానికంగా సేవ్ అవుతోంది...',
      startNewDraftBtn: 'కొత్త డ్రాఫ్ట్ ప్రారంభించండి',
      clearDraftBtn: 'డ్రాఫ్ట్ క్లియర్ చేయండి',
      validationLabels: {
        childName: 'పిల్లల పేరు',
        ageMonths: 'వయస్సు',
        weightKg: 'బరువు (kg)',
        heightCm: 'ఎత్తు (cm)',
        rawTranscript: 'టైప్ చేసిన నోట్'
      }
    },
    review: {
      heading: '3. సమీక్ష, చదివి వినిపించడం & స్థానిక సేవ్',
      savedLocalBadge: 'స్థానికంగా సేవ్ అయింది — సింక్ పెండింగ్',
      saveErrorBadge: 'స్థానిక సేవ్ విఫలమైంది — సేవ్ కాలేదు',
      savingBadge: 'స్థానికంగా సేవ్ చేస్తోంది...',
      confirmedUnsavedBadge: 'నిర్ధారించబడింది — ఇంకా సేవ్ కాలేదు',
      awaitingConfirmBadge: 'స్పష్టమైన నిర్ధారణ కోసం వేచి ఉంది',
      speakingReadbackBadge: 'చదివి వినిపిస్తోంది',
      validatedUnconfirmedBadge: 'సరిచూసింది — ఇంకా నిర్ధారించలేదు / సేవ్ కాలేదు',
      needsReviewBadge: 'సమీక్ష అవసరం — డ్రాఫ్ట్ మార్పులో ఉంది',
      idleBadge: 'ఖాళీ డ్రాఫ్ట్',
      separationSaved: 'INDEXEDDB లో స్థానికంగా సేవ్ అయింది (సింక్ క్యూలో ఉంది)',
      separationStale: 'పాత రికార్డ్ వ్యత్యాసం — మళ్ళీ లోడ్ చేయండి',
      separationSaveFailed: 'INDEXEDDB సేవ్ విఫలం — రికార్డ్ సేవ్ కాలేదు',
      separationConfirmedUnsaved: 'నిర్ధారించబడింది — ఇంకా సేవ్ కాలేదు',
      separationDefault: 'నిర్ధారించని డ్రాఫ్ట్ — నిర్ధారించే వరకు సేవ్ కాదు',
      separationFootnote:
        'నిర్ధారించిన డ్రాఫ్ట్‌లు ఆఫ్‌లైన్‌లో KaryaLoopDB (IndexedDB) లో pending_sync గా నిల్వ ఉంటాయి.',
      nextDraftUuid: 'తదుపరి డ్రాఫ్ట్ UUID',
      correctionUuid: 'సవరణ రికార్డ్ UUID',
      draftUuid: 'డ్రాఫ్ట్ UUID',
      inputModeLang: 'నమోదు విధానం & భాష',
      confirmStatusLabel: 'నిర్ధారణ స్థితి',
      persistenceStatusLabel: 'నిల్వ స్థితి',
      diagnosticsHeadingOffline: 'పార్సర్ వివరాలు (స్థానిక నియమ-ఆధారిత మాత్రమే)',
      diagnosticsHeadingAi: 'పార్సర్ వివరాలు (ఐచ్ఛిక AI సూచన — సమీక్ష మాత్రమే)',
      parserSourceLabel: 'పార్సర్ మూలం',
      parserSourceOffline: 'rule_based (ఆఫ్‌లైన్ నియమ-ఆధారిత)',
      parserSourceAi: 'llm_optional (సమీక్ష కోసం AI సూచన)',
      detectedLangConfidence: 'గుర్తించిన భాష & ఖచ్చితత్వం',
      unassignedLabel: 'కేటాయించని సంఖ్యలు',
      warningsTitle: 'హెచ్చరికలు / సమీక్ష గమనికలు:',
      persistedSummaryHeading: 'సేవ్ అయిన నమూనా రికార్డ్ సారాంశం',
      validatedSummaryHeading: 'సరిచూసిన డ్రాఫ్ట్ సారాంశం',
      notSavedLocally: 'స్థానికంగా సేవ్ కాలేదు',
      childName: 'పిల్లల పేరు',
      canonicalAge: 'ప్రామాణిక వయస్సు',
      weight: 'బరువు',
      height: 'ఎత్తు',
      typedTranscript: 'టైప్ చేసిన నోట్',
      noTranscript: 'లేదు (ఫారమ్ ద్వారా నేరుగా నమోదు చేశారు)',
      demoMarker: 'డెమో గుర్తు',
      currentNotePrefix: 'ప్రస్తుత నోట్:',
      missingFieldsPrefix: 'అవసరమైన ఖాళీ ఫీల్డులు:',
      readyToStageHint: 'పై 4 వివరాలను సరిచూసి “సమీక్షించండి & చదివి వినిపించండి” బటన్ నొక్కండి.'
    },
    confirm: {
      heading: 'చదివి వినిపించడం & స్పష్టమైన నిర్ధారణ',
      spokenSummaryPrefix: 'చదివే సారాంశం',
      speakingNote: 'చదివి వినిపిస్తోంది... మాట పూర్తయిన 350ms తర్వాత వాయిస్ నిర్ధారణ మొదలవుతుంది.',
      skipReadbackBtn: 'దాటవేయి → నిర్ధారించండి',
      cancelEditBtn: 'వద్దు — సవరించండి',
      awaitingPromptPrefix: 'నిర్ధారించడానికి Yes లేదా మార్చడానికి No నొక్కండి:',
      yesTapBtn: 'అవును — నిర్ధారించండి (Yes / Avunu / Haan)',
      noTapBtn: 'కాదు — మార్చండి (No / Kaadu / Nahi)',
      startVoiceConfirm: 'వాయిస్ నిర్ధారణ ప్రారంభించండి',
      stopVoiceConfirm: 'వాయిస్ నిర్ధారణ ఆపండి',
      startingVoiceConfirm: 'వాయిస్ నిర్ధారణ మొదలవుతోంది...',
      stoppingVoiceConfirm: 'మైక్ ఆగుతోంది...',
      replayReadbackBtn: 'మళ్ళీ వినిపించండి',
      confirmInterimLabel: 'వినబడుతున్న మాట:',
      confirmedUnsavedTitle: 'నిర్ధారించబడింది — ఇంకా సేవ్ కాలేదు',
      savingTitle: 'KaryaLoopDB (IndexedDB) లో సేవ్ చేస్తోంది...',
      savedLocalTitle: 'స్థానికంగా సేవ్ అయింది (సింక్ పెండింగ్)',
      staleErrorTitle: 'పాత రికార్డ్ వ్యత్యాసం — సేవ్ చేయడం సాధ్యం కాదు',
      saveErrorTitle: 'స్థానిక సేవ్ విఫలమైంది — సేవ్ కాలేదు',
      reloadCorrectionBtn: 'తాజాది లోడ్ చేసి మళ్ళీ సవరించండి',
      retrySaveBtn: 'మళ్ళీ సేవ్ ప్రయత్నించండి',
      editSaveErrorBtn: 'వివరాలు మార్చండి (నిర్ధారణ పోతుంది)',
      startNewDraftBtn: 'కొత్త డ్రాఫ్ట్ ప్రారంభించండి',
      phraseHints: {
        en: 'స్పష్టంగా "Yes" / "Confirm" లేదా "No" / "Cancel" చెప్పండి',
        te: 'స్పష్టంగా "Avunu" / "అవును" లేదా "Kaadu" / "కాదు" చెప్పండి',
        hi: 'స్పష్టంగా "Haan" / "हाँ" లేదా "Nahi" / "नहीं" చెప్పండి'
      }
    },
    records: {
      heading: '4. ఆఫ్‌లైన్ స్థానిక రికార్డులు (KaryaLoopDB)',
      loadingBadge: 'IndexedDB లోడ్ అవుతోంది...',
      errorBadge: 'IndexedDB లోపం',
      offlineFootnote:
        'IndexedDB లో సేవ్ అయిన నమూనా రికార్డులు. శోధన, ఫిల్టర్, ప్రింట్ మరియు CSV ఎగుమతి నెట్‌వర్క్ లేకుండా 100% ఆఫ్‌లైన్‌లో పనిచేస్తాయి.',
      searchLabel: 'స్థానిక రికార్డులలో వెతకండి (ఆఫ్‌లైన్)',
      searchPlaceholder: 'పేరు, ID, వయస్సు, భాష, నోట్ లేదా YYYY-MM-DD',
      clearSearchBtn: 'క్లియర్',
      quickTabs: {
        all: 'అన్నీ',
        pending_sync: 'సింక్ పెండింగ్',
        synced: 'సింక్ అయింది',
        sync_failed: 'సింక్ విఫలం',
        demo_alert: 'డెమో అలర్ట్'
      },
      languageFilterLabel: 'భాష',
      allLanguages: 'అన్ని భాషలు',
      syncStatusFilterLabel: 'సింక్ స్థితి',
      allSyncStates: 'అన్ని సింక్ స్థితులు',
      screeningFilterLabel: 'DEMO స్క్రీనింగ్',
      allScreeningStates: 'అన్ని DEMO స్థితులు',
      screeningDemoReview: 'DEMO అలర్ట్ (demo_review)',
      screeningDemoOk: 'DEMO క్లియర్ (demo_ok)',
      screeningUnscreened: 'పాత స్క్రీన్ చేయనివి',
      dateFromLabel: 'ప్రారంభ తేదీ (UTC)',
      dateToLabel: 'ముగింపు తేదీ (UTC)',
      printBtn: 'రిజిస్టర్ ప్రింట్',
      exportFilteredBtn: 'ఫిల్టర్ CSV ఎగుమతి',
      exportAllBtn: 'అన్ని CSV ఎగుమతి',
      exportCsvBtn: 'CSV ఎగుమతి',
      clearFiltersBtn: 'ఫిల్టర్లు క్లియర్',
      showingPrefix: 'చూపిస్తోంది:',
      showingOf: '/',
      storedRecordsLabel: 'రికార్డులు',
      noRecordsYet: 'ఇంకా స్థానిక రికార్డులు సేవ్ కాలేదు. పై ఫారమ్‌లో ఒక డ్రాఫ్ట్‌ను నిర్ధారించి సేవ్ చేయండి.',
      noMatchingRecords: 'ఈ ఫిల్టర్లకు సరిపోలే రికార్డులు లేవు. మీ డేటా IndexedDB లో భద్రంగా ఉంది.',
      resetFiltersBtn: 'శోధన & ఫిల్టర్లు రీసెట్ చేయండి',
      ageLabel: 'వయస్సు',
      weightHeightLabel: 'బరువు / ఎత్తు',
      confirmationLabel: 'నిర్ధారణ వివరాలు',
      sourceLangLabel: 'మూలం & భాష',
      retriesLabel: 'సింక్ ప్రయత్నాలు',
      syncedAtLabel: 'సింక్ సమయం (UTC)',
      notSyncedYet: 'ఇంకా సింక్ కాలేదు',
      timestampsUuidLabel: 'సమయం & రికార్డ్ UUID (UTC)',
      screeningNoticeLabel: 'స్క్రీనింగ్ & డేటా గమనిక',
      nonRetryableTitle: 'మళ్ళీ ప్రయత్నించలేని విఫలం — సవరణ అవసరం',
      retryableTitle: 'మళ్ళీ ప్రయత్నించగల విఫలం — Sync Now నొక్కండి',
      correctFailedBtn: 'విఫలమైన రికార్డును సవరించండి',
      editingInFormBtn: 'పై ఫారమ్‌లో సవరిస్తోంది',
      syncStatusLabels: {
        pending_sync: 'సింక్ పెండింగ్',
        syncing: 'సింక్ అవుతోంది...',
        synced: 'సింక్ అయింది',
        sync_failed: 'సింక్ విఫలం'
      }
    }
  },
  hi: {
    localeCode: 'hi',
    localeNativeName: 'हिन्दी',
    app: {
      skipToMain: 'मुख्य प्रविष्टि कार्यक्षेत्र पर जाएँ',
      uiLanguageLabel: 'ऐप भाषा',
      uiLanguageHint: 'केवल स्क्रीन लेबल बदलती है; सक्रिय ड्राफ़्ट या वॉइस भाषा नहीं बदलती।',
      badge: 'M9 ऑफ़लाइन PWA, हिन्दी/तेलुगु/अंग्रेज़ी और वैकल्पिक AI',
      title: 'KaryaLoop (कार्यलूप)',
      tagline: '“एक बार बोलें। ऑफ़लाइन काम करता है। बाद में सिंक होता है।”',
      subtitle: 'आँगनवाड़ी कार्यकर्ताओं के लिए वॉइस-फर्स्ट, ऑफ़लाइन-फर्स्ट बाल वृद्धि प्रविष्टि प्रोटोटाइप।',
      disclaimerTitle: 'केवल सिंथेटिक डेमो प्रोटोटाइप — DEMO ONLY — NOT FOR CLINICAL USE',
      disclaimerBody: 'असली बच्चों का व्यक्तिगत डेटा (PII) या चिकित्सीय स्वास्थ्य रिकॉर्ड कभी दर्ज न करें।'
    },
    pwa: {
      regionLabel: 'ऐप अपडेट सूचना',
      updateReadyTitle: 'KaryaLoop का नया संस्करण ऑफ़लाइन तैयार है।',
      updateReadyBody:
        'कैश किया गया अपडेट लागू करने के लिए सुविधा अनुसार रीलोड करें। IndexedDB रिकॉर्ड सुरक्षित रहेंगे।',
      updateBlockedDraftNotice:
        'अपूर्ण या अपुष्ट ड्राफ़्ट मौजूद होने पर अपडेट सक्रियण और रीलोड अवरुद्ध रहता है। पहले ऊपर ड्राफ़्ट सेव करें या साफ़ करें।',
      reloadNowBtn: 'अपडेट के लिए रीलोड करें',
      showUpdateBtn: 'अपडेट दिखाएँ',
      laterBtn: 'बाद में',
      dismissedNotice: 'अपडेट टाला गया — आपका सक्रिय ड्राफ़्ट सुरक्षित है।'
    },
    summary: {
      regionLabel: 'स्थानीय रिकॉर्ड सारांश',
      heading: 'स्थानीय रिकॉर्ड सारांश',
      totalSaved: 'कुल सेव',
      pendingSync: 'सिंक लंबित',
      syncFailed: 'सिंक विफल',
      demoAlerts: 'DEMO अलर्ट',
      demoAlertsHint: 'DEMO ONLY — NOT FOR CLINICAL USE',
      checkingValue: '—'
    },
    readiness: {
      heading: 'सिस्टम स्थिति व सिंक कतार',
      ariaLabel: 'सिस्टम स्थिति',
      syncNowBtn: 'अभी सिंक करें',
      syncingBtn: 'सिंक हो रहा है...',
      refreshBtn: 'रीफ्रेश',
      browserNetworkLabel: 'ब्राउज़र नेटवर्क (संकेत मात्र)',
      onlineHint: 'ऑनलाइन संकेत',
      offlineHint: 'ऑफ़लाइन संकेत',
      localDbLabel: 'स्थानीय IndexedDB (M5)',
      checkingDb: 'IndexedDB जाँच रहा है...',
      unavailableDb: 'उपलब्ध नहीं / त्रुटि',
      savedCountSuffix: 'सेव',
      backendApiLabel: 'बैकएंड API (/api/health)',
      reachable: 'उपलब्ध',
      unreachable: 'अनुपलब्ध',
      checking: 'जाँच रहा है...',
      serverStoreLabel: 'सर्वर सिंक स्टोर (M6)',
      serverOffline: 'ऑफ़लाइन / API अनुपलब्ध',
      storeError: 'स्टोर त्रुटि',
      storedSuffix: 'संग्रहीत',
      queueBreakdownLabel: 'स्थानीय कतार विवरण',
      pending: 'लंबित',
      syncing: 'सिंक हो रहा',
      synced: 'सिंक पूर्ण',
      retryableFailed: 'पुनः प्रयास योग्य विफल',
      actionRequired: 'सुधार आवश्यक',
      optionalLlmLabel: 'वैकल्पिक AI / LLM (/api/extract)',
      llmKeyNotSet: 'key not set',
      llmConfigured: 'कॉन्फ़िगर (सर्वर-साइड)',
      llmChecking: 'जाँच रहा है...',
      llmUnavailable: 'ऑफ़लाइन (key not set / अनुपलब्ध)',
      syncInProgressBanner: 'लंबित स्थानीय रिकॉर्ड Express POST /api/sync पर भेजे जा रहे हैं...',
      wakingServerBanner:
        'क्लाउड सिंक सर्वर सक्रिय हो रहा है (निःशुल्क सर्वर शुरू होने में ~60 सेकंड लग सकते हैं)। ऑफ़लाइन प्रविष्टि और स्थानीय संग्रहण सक्रिय रहते हैं।',
      footnote:
        '/api/health केवल स्थानीय Express सर्वर की पहुँच जाँचता है, सार्वजनिक इंटरनेट नहीं। पुष्ट ड्राफ़्ट ऑफ़लाइन KaryaLoopDB में सुरक्षित रहते हैं।',
      healthErrorPrefix: 'बैकएंड जाँच विफल'
    },
    transcript: {
      heading: '1. वॉइस, सैंपल क्लिप और टाइप नोट',
      modeBadge: 'ऑफ़लाइन नियम-आधारित पार्सर (मुख्य)',
      hint:
        'भाषा चुनें और माइक से बोलें, सैंपल क्लिप चलाएँ या नीचे टाइप करें। स्थानीय पार्सर 100% ऑफ़लाइन काम करता है और समीक्षा (needs_review) में भेजता है।',
      voiceLocaleLegend: 'वॉइस व प्रविष्टि भाषा',
      voiceLocaleAria: 'वॉइस और प्रविष्टि भाषा चुनें',
      languageOptions: {
        en: 'अंग्रेज़ी (en-IN)',
        te: 'तेलुगु (te-IN)',
        hi: 'हिन्दी (hi-IN)'
      },
      inputLabel: 'ट्रांसक्रिप्ट / टाइप नोट (ऑफ़लाइन विकल्प)',
      placeholder: 'ऊपर बोलें या यहाँ लिखें: Demo Rohan ढाई साल पंद्रह किलो एक सौ पांच cm',
      charactersLabel: 'अक्षर',
      extractOfflineBtn: 'फ़ील्ड निकालें (ऑफ़लाइन पार्सर)',
      extractAiBtn: 'वैकल्पिक AI से निकालें (ऑनलाइन)',
      extractAiLoadingBtn: 'वैकल्पिक AI अनुरोध...',
      aiStatusPrefix: 'वैकल्पिक LLM स्थिति:',
      aiKeyNotSetNotice:
        'वैकल्पिक AI उपलब्ध नहीं है: key not set। स्थानीय ऑफ़लाइन पार्सर सक्रिय है।',
      aiOfflineNotice:
        'ऑफ़लाइन रहते हुए /api/extract उपलब्ध नहीं है। ऊपर दिए ऑफ़लाइन पार्सर का उपयोग करें।',
      aiConfiguredNotice:
        'सर्वर AI उपलब्ध है। AI सुझाव केवल समीक्षा के लिए हैं — स्वतः पुष्टि या सेव नहीं करते।',
      aiSuggestionTitle: 'वैकल्पिक AI सुझाव (समीक्षा आवश्यक — पुष्ट या सेव नहीं)',
      aiSuggestionNote:
        'ऊपर लिखे नोट से हर संख्या की जाँच करें। बहु-शब्द संख्याओं के लिए सटीक ऑफ़लाइन पार्सर भी उपयोग कर सकते हैं।',
      extractedSummarySuffix: 'फ़ील्ड निकाले गए — नीचे जाँचकर आगे बढ़ें।',
      unassignedPrefix: 'अनिर्धारित संख्याएँ (स्वतः नहीं भरी गईं):',
      conflictsNotice:
        'आपके द्वारा हाथ से भरे या सुधारे गए मान सुरक्षित रखे गए हैं; नीचे विवरण जाँचें।'
    },
    voice: {
      startMic: 'माइक शुरू करें',
      stopMic: 'माइक रोकें',
      startingMic: 'माइक शुरू हो रहा है...',
      stoppingMic: 'माइक रुक रहा है...',
      statusListening: 'सुन रहा है',
      statusStarting: 'माइक शुरू हो रहा',
      statusStopping: 'रिकॉर्डिंग समाप्त हो रही...',
      statusDenied: 'माइक अनुमति अस्वीकृत',
      statusError: 'वॉइस कैप्चर त्रुटि',
      statusUnsupported: 'ब्राउज़र SpeechRecognition समर्थित नहीं',
      statusReady: 'तैयार',
      privacyPrefix: 'गोपनीयता व नेटवर्क सूचना:',
      privacyBody:
        'KaryaLoop ऑडियो रिकॉर्ड या अपलोड नहीं करता। ब्राउज़र Web Speech API विक्रेता क्लाउड सेवा का उपयोग करता है और सामान्यतः इंटरनेट चाहता है (लोकल /api/health से भिन्न)।',
      privacyOfflineFallback: 'टाइपिंग और सैंपल क्लिप पूरी तरह ऑफ़लाइन चलते हैं।',
      offlineWarning:
        'ब्राउज़र नेटवर्क ऑफ़लाइन दिख रहा है — लाइव क्लाउड SpeechRecognition विफल हो सकता है। नीचे सैंपल क्लिप या टाइप नोट का उपयोग करें (100% ऑफ़लाइन)।',
      interimLabel: 'अंतरिम वाक् (अभी अंतिम नहीं):'
    },
    samples: {
      heading: 'ऑफ़लाइन सैंपल वॉइस क्लिप (डेमो)',
      hint: 'बिना माइक तेलुगु, हिन्दी, अंग्रेज़ी जाँचने के लिए क्लिप चलाएँ और Use Transcript दबाएँ।',
      useTranscriptBtn: 'ट्रांसक्रिप्ट उपयोग करें (Use Transcript)',
      unsupportedAudio: 'आपका ब्राउज़र ऑडियो प्लेबैक समर्थित नहीं करता।'
    },
    form: {
      heading: '2. बाल वृद्धि प्रविष्टि फ़ॉर्म',
      staleSnapshotPill: 'पुराना स्नैपशॉट लॉक',
      correctionModePill: 'सुधार मोड',
      readOnlyPill: 'केवल पढ़ने योग्य',
      draftOnlyPill: 'केवल ड्राफ़्ट',
      correctingPrefix: 'विफल रिकॉर्ड सुधार',
      cancelCorrectionBtn: 'सुधार रद्द करें',
      savedReadOnlyNote: 'सेव रिकॉर्ड लॉक है। नई प्रविष्टि के लिए नीचे नया ड्राफ़्ट शुरू करें दबाएँ।',
      priorReviewClearedNote:
        'ड्राफ़्ट बदला गया — पिछली समीक्षा/पुष्टि हट गई। रीड-बैक से पहले पुनः जाँचें।',
      conflictsTitle: 'मैन्युअल सुधार सुरक्षित रखे गए:',
      errorSummaryPrefix: 'कृपया',
      errorSummarySuffix: 'त्रुटि/त्रुटियाँ ठीक करें:',
      childNameLabel: 'बच्चे का नाम (केवल डेमो)',
      childNameHint: '1–80 अक्षर। असली बच्चों के नाम या व्यक्तिगत डेटा न लिखें।',
      ageLegend: 'बच्चे की आयु',
      ageUnitAria: 'आयु इकाई',
      months: 'महीने',
      years: 'साल',
      ageValueLabel: 'आयु मान',
      canonicalAgePrefix: 'मानक आयु (महीनों में)',
      monthsHint: '0 से अधिक और 240 महीनों तक।',
      yearsHint: '0 से अधिक और 20 साल तक (1–240 महीनों में परिवर्तित)।',
      weightLabel: 'वज़न (किलो / kg)',
      weightHint: '0 से अधिक, 100 kg तक धनात्मक संख्या।',
      heightLabel: 'ऊँचाई (सेमी / cm)',
      heightHint: '0 से अधिक, 220 cm तक धनात्मक संख्या।',
      demoToggleTitle: 'डेमो समीक्षा हेतु चिह्नित करें',
      demoToggleTag: '(M7 सिंथेटिक अलर्ट)',
      demoToggleHint:
        'DEMO ONLY — NOT FOR CLINICAL USE। यह केवल UI अलर्ट प्रदर्शन है; इसमें WHO मानक या चिकित्सीय निदान नहीं हैं।',
      submitReviewBtn: 'समीक्षा करें व बोलकर सुनाएँ',
      savingLocallyBtn: 'स्थानीय रूप से सेव हो रहा है...',
      startNewDraftBtn: 'नया ड्राफ़्ट शुरू करें',
      clearDraftBtn: 'ड्राफ़्ट साफ़ करें',
      validationLabels: {
        childName: 'बच्चे का नाम',
        ageMonths: 'आयु',
        weightKg: 'वज़न (kg)',
        heightCm: 'ऊँचाई (cm)',
        rawTranscript: 'टाइप नोट'
      }
    },
    review: {
      heading: '3. समीक्षा, रीड-बैक व स्थानीय सेव',
      savedLocalBadge: 'स्थानीय सेव पूर्ण — सिंक लंबित',
      saveErrorBadge: 'स्थानीय सेव विफल — सेव नहीं हुआ',
      savingBadge: 'स्थानीय रूप से सेव हो रहा है...',
      confirmedUnsavedBadge: 'पुष्ट — अभी सेव नहीं हुआ',
      awaitingConfirmBadge: 'स्पष्ट पुष्टि की प्रतीक्षा',
      speakingReadbackBadge: 'बोलकर सुना रहा है',
      validatedUnconfirmedBadge: 'ड्राफ़्ट जाँचा गया — अपुष्ट व असेव्ड',
      needsReviewBadge: 'समीक्षा आवश्यक — ड्राफ़्ट संपादन',
      idleBadge: 'खाली ड्राफ़्ट',
      separationSaved: 'INDEXEDDB में स्थानीय सेव पूर्ण (सिंक कतार में)',
      separationStale: 'पुराना स्नैपशॉट विवाद — रीलोड आवश्यक',
      separationSaveFailed: 'INDEXEDDB सेव विफल — ड्राफ़्ट सेव नहीं हुआ',
      separationConfirmedUnsaved: 'पुष्ट — अभी सेव नहीं',
      separationDefault: 'अपुष्ट ड्राफ़्ट — स्पष्ट पुष्टि तक सेव नहीं होगा',
      separationFootnote:
        'पुष्ट ड्राफ़्ट ऑफ़लाइन KaryaLoopDB (IndexedDB) में pending_sync के रूप में सेव होते हैं।',
      nextDraftUuid: 'अगला ड्राफ़्ट UUID',
      correctionUuid: 'सुधार रिकॉर्ड UUID',
      draftUuid: 'ड्राफ़्ट UUID',
      inputModeLang: 'इनपुट प्रकार व भाषा',
      confirmStatusLabel: 'पुष्टि स्थिति',
      persistenceStatusLabel: 'संग्रहण स्थिति',
      diagnosticsHeadingOffline: 'पार्सर विवरण (स्थानीय नियम-आधारित मात्र)',
      diagnosticsHeadingAi: 'पार्सर विवरण (वैकल्पिक AI सुझाव — केवल समीक्षा)',
      parserSourceLabel: 'पार्सर स्रोत',
      parserSourceOffline: 'rule_based (ऑफ़लाइन नियम-आधारित)',
      parserSourceAi: 'llm_optional (समीक्षा-मात्र AI सुझाव)',
      detectedLangConfidence: 'पहचानी गई भाषा व स्तर',
      unassignedLabel: 'अनिर्धारित संख्याएँ',
      warningsTitle: 'पार्सर चेतावनियाँ / समीक्षा नोट:',
      persistedSummaryHeading: 'सेव सिंथेटिक रिकॉर्ड सारांश',
      validatedSummaryHeading: 'जाँचा गया ड्राफ़्ट सारांश',
      notSavedLocally: 'स्थानीय रूप से सेव नहीं हुआ',
      childName: 'बच्चे का नाम',
      canonicalAge: 'मानक आयु',
      weight: 'वज़न',
      height: 'ऊँचाई',
      typedTranscript: 'टाइप नोट',
      noTranscript: 'कोई नहीं (सीधे फ़ॉर्म से प्रविष्टि)',
      demoMarker: 'डेमो चिह्न',
      currentNotePrefix: 'वर्तमान नोट:',
      missingFieldsPrefix: 'अधूरे आवश्यक फ़ील्ड:',
      readyToStageHint: 'ऊपर चारों फ़ील्ड जाँचकर “समीक्षा करें व बोलकर सुनाएँ” बटन दबाएँ।'
    },
    confirm: {
      heading: 'रीड-बैक और स्पष्ट पुष्टि',
      spokenSummaryPrefix: 'बोला गया सारांश',
      speakingNote: 'बोलकर सुना रहा है... आवाज़ पूरी होने के 350ms बाद वॉइस पुष्टि खुलेगी।',
      skipReadbackBtn: 'रीड-बैक छोड़ें → पुष्टि करें',
      cancelEditBtn: 'नहीं — संपादित करें',
      awaitingPromptPrefix: 'पुष्टि के लिए Yes या सुधार के लिए No चुनें:',
      yesTapBtn: 'हाँ — पुष्टि करें (Yes / Haan / Avunu)',
      noTapBtn: 'नहीं — सुधारें (No / Nahi / Kaadu)',
      startVoiceConfirm: 'वॉइस पुष्टि शुरू करें',
      stopVoiceConfirm: 'वॉइस पुष्टि रोकें',
      startingVoiceConfirm: 'वॉइस पुष्टि शुरू हो रही...',
      stoppingVoiceConfirm: 'माइक रुक रहा है...',
      replayReadbackBtn: 'फिर से सुनें',
      confirmInterimLabel: 'अंतरिम सुना गया:',
      confirmedUnsavedTitle: 'पुष्ट — अभी सेव नहीं',
      savingTitle: 'KaryaLoopDB (IndexedDB) में सेव हो रहा है...',
      savedLocalTitle: 'स्थानीय सेव पूर्ण (सिंक लंबित)',
      staleErrorTitle: 'पुराना रिकॉर्ड विवाद — सेव संभव नहीं',
      saveErrorTitle: 'स्थानीय सेव विफल — रिकॉर्ड सेव नहीं हुआ',
      reloadCorrectionBtn: 'नवीनतम लोड कर पुनः सुधारें',
      retrySaveBtn: 'पुनः सेव प्रयास करें',
      editSaveErrorBtn: 'फ़ील्ड संपादित करें (पुष्टि हटेगी)',
      startNewDraftBtn: 'नया ड्राफ़्ट शुरू करें',
      phraseHints: {
        en: 'स्पष्ट बोलें "Yes" / "Confirm" या "No" / "Cancel"',
        te: 'स्पष्ट बोलें "Avunu" / "అవును" या "Kaadu" / "కాదు"',
        hi: 'स्पष्ट बोलें "Haan" / "हाँ" या "Nahi" / "नहीं"'
      }
    },
    records: {
      heading: '4. ऑफ़लाइन स्थानीय रिकॉर्ड (KaryaLoopDB)',
      loadingBadge: 'IndexedDB लोड हो रहा...',
      errorBadge: 'IndexedDB त्रुटि',
      offlineFootnote:
        'ब्राउज़र IndexedDB में सेव सिंथेटिक रिकॉर्ड। खोज, फ़िल्टर, प्रिंट और CSV निर्यात 100% ऑफ़लाइन चलते हैं।',
      searchLabel: 'स्थानीय रिकॉर्ड खोजें (ऑफ़लाइन)',
      searchPlaceholder: 'नाम, ID, आयु, भाषा, नोट या YYYY-MM-DD',
      clearSearchBtn: 'साफ़ करें',
      quickTabs: {
        all: 'सभी',
        pending_sync: 'सिंक लंबित',
        synced: 'सिंक पूर्ण',
        sync_failed: 'सिंक विफल',
        demo_alert: 'डेमो अलर्ट'
      },
      languageFilterLabel: 'भाषा',
      allLanguages: 'सभी भाषाएँ',
      syncStatusFilterLabel: 'सिंक स्थिति',
      allSyncStates: 'सभी सिंक स्थितियाँ',
      screeningFilterLabel: 'DEMO स्क्रीनिंग',
      allScreeningStates: 'सभी DEMO स्थितियाँ',
      screeningDemoReview: 'DEMO अलर्ट (demo_review)',
      screeningDemoOk: 'DEMO सामान्य (demo_ok)',
      screeningUnscreened: 'पुराने बिना स्क्रीनिंग',
      dateFromLabel: 'प्रारंभ तिथि (UTC)',
      dateToLabel: 'अंतिम तिथि (UTC)',
      printBtn: 'रजिस्टर प्रिंट',
      exportFilteredBtn: 'फ़िल्टर CSV निर्यात',
      exportAllBtn: 'सभी CSV निर्यात',
      exportCsvBtn: 'CSV निर्यात',
      clearFiltersBtn: 'फ़िल्टर हटाएँ',
      showingPrefix: 'दिख रहे:',
      showingOf: '/',
      storedRecordsLabel: 'संग्रहीत रिकॉर्ड',
      noRecordsYet: 'अभी कोई स्थानीय रिकॉर्ड सेव नहीं है। ऊपर फ़ॉर्म से एक ड्राफ़्ट पुष्ट कर सेव करें।',
      noMatchingRecords: 'इस खोज या फ़िल्टर से कोई रिकॉर्ड नहीं मिला। IndexedDB में डेटा सुरक्षित है।',
      resetFiltersBtn: 'खोज व फ़िल्टर रीसेट करें',
      ageLabel: 'आयु',
      weightHeightLabel: 'वज़न / ऊँचाई',
      confirmationLabel: 'पुष्टि विवरण',
      sourceLangLabel: 'स्रोत व भाषा',
      retriesLabel: 'सिंक प्रयास',
      syncedAtLabel: 'सिंक समय (UTC)',
      notSyncedYet: 'अभी सिंक नहीं',
      timestampsUuidLabel: 'समय व रिकॉर्ड UUID (UTC)',
      screeningNoticeLabel: 'स्क्रीनिंग व डेटा सूचना',
      nonRetryableTitle: 'अ-पुनःप्रयास योग्य विफलता — सुधार आवश्यक',
      retryableTitle: 'पुनः प्रयास योग्य विफलता — Sync Now दबाएँ',
      correctFailedBtn: 'विफल रिकॉर्ड सुधारें व पुनः पुष्ट करें',
      editingInFormBtn: 'ऊपर फ़ॉर्म में संपादित हो रहा है',
      syncStatusLabels: {
        pending_sync: 'सिंक लंबित',
        syncing: 'सिंक हो रहा...',
        synced: 'सिंक पूर्ण',
        sync_failed: 'सिंक विफल'
      }
    }
  }
};
