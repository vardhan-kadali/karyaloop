import type { AppUiTranslations } from '../i18n/translations';
import type {
  ClientSyncRunSummary,
  HealthPayload,
  LocalStorageHealthStatus,
  QueueSyncCounts
} from '../types/growth';

export type ApiReachability = 'checking' | 'reachable' | 'unreachable';

interface SystemReadinessCardProps {
  apiStatus: ApiReachability;
  health: HealthPayload | null;
  healthError: string | null;
  browserOnline: boolean;
  localStorageStatus: LocalStorageHealthStatus;
  queueCounts: QueueSyncCounts;
  localStorageError: string | null;
  isSyncing: boolean;
  isWakingServer?: boolean;
  lastSyncSummary: ClientSyncRunSummary | null;
  syncNotice: string | null;
  t: AppUiTranslations['readiness'];
  onRefresh: () => void;
  onSyncNow: () => void;
}

export function SystemReadinessCard({
  apiStatus,
  health,
  healthError,
  browserOnline,
  localStorageStatus,
  queueCounts,
  localStorageError,
  isSyncing,
  isWakingServer = false,
  lastSyncSummary,
  syncNotice,
  t,
  onRefresh,
  onSyncNow
}: SystemReadinessCardProps) {
  const localDbLabel =
    localStorageStatus === 'checking'
      ? t.checkingDb
      : localStorageStatus === 'error'
        ? t.unavailableDb
        : `${queueCounts.total} ${t.savedCountSuffix}`;

  const serverStorageLabel =
    health === null
      ? apiStatus === 'checking'
        ? t.checking
        : t.serverOffline
      : health.storage.ready
        ? `${health.storage.recordCount} ${t.storedSuffix}`
        : t.storeError;

  const llmLabel =
    health === null
      ? apiStatus === 'checking'
        ? t.llmChecking
        : t.llmUnavailable
      : health.llm.configured
        ? t.llmConfigured
        : health.llm.status;

  return (
    <section className="status-card" aria-label={t.ariaLabel}>
      <div className="status-header">
        <h2>{t.heading}</h2>
        <div className="status-header-actions">
          <button
            type="button"
            className="btn-primary sync-now-btn"
            onClick={onSyncNow}
            disabled={isSyncing || localStorageStatus === 'error'}
          >
            {isSyncing ? t.syncingBtn : t.syncNowBtn}
          </button>
          <button type="button" className="refresh-btn" onClick={onRefresh}>
            {t.refreshBtn}
          </button>
        </div>
      </div>

      <dl className="status-grid">
        <div className="status-item">
          <dt>{t.browserNetworkLabel}</dt>
          <dd className={browserOnline ? 'status-neutral' : 'status-warn'}>
            {browserOnline ? t.onlineHint : t.offlineHint}
          </dd>
        </div>

        <div className="status-item">
          <dt>{t.localDbLabel}</dt>
          <dd
            className={
              localStorageStatus === 'ready'
                ? 'status-ok'
                : localStorageStatus === 'error'
                  ? 'status-err'
                  : 'status-warn'
            }
          >
            {localDbLabel}
          </dd>
        </div>

        <div className="status-item">
          <dt>{t.backendApiLabel}</dt>
          <dd
            className={
              apiStatus === 'reachable'
                ? 'status-ok'
                : apiStatus === 'unreachable'
                  ? 'status-err'
                  : 'status-warn'
            }
          >
            {apiStatus === 'reachable'
              ? t.reachable
              : apiStatus === 'unreachable'
                ? t.unreachable
                : t.checking}
          </dd>
        </div>

        <div className="status-item">
          <dt>{t.serverStoreLabel}</dt>
          <dd className={health?.storage.ready ? 'status-ok' : 'status-warn'}>
            {serverStorageLabel}
          </dd>
        </div>

        <div className="status-item review-item-wide">
          <dt>{t.queueBreakdownLabel}</dt>
          <dd className="sync-breakdown-dd">
            {t.pending}: {queueCounts.pendingSync} &middot; {t.syncing}: {queueCounts.syncing}{' '}
            &middot; {t.synced}: {queueCounts.synced} &middot; {t.retryableFailed}:{' '}
            {queueCounts.retryableFailed} &middot; {t.actionRequired}:{' '}
            {queueCounts.nonRetryableFailed}
          </dd>
        </div>

        <div className="status-item review-item-wide">
          <dt>{t.optionalLlmLabel}</dt>
          <dd className={health?.llm.configured ? 'status-ok' : 'status-warn'}>
            {llmLabel}
          </dd>
        </div>
      </dl>

      {isSyncing && (
        <p className="info-banner" role="status" aria-live="polite">
          {t.syncInProgressBanner}
        </p>
      )}

      {isWakingServer && (
        <p className="info-banner" role="status" aria-live="polite">
          {t.wakingServerBanner}
        </p>
      )}

      {syncNotice && (
        <p
          className={
            lastSyncSummary && lastSyncSummary.failedCount > 0 ? 'warning-banner' : 'info-banner'
          }
          role="status"
          aria-live="polite"
        >
          {syncNotice}
        </p>
      )}

      {lastSyncSummary?.errorMessage && (
        <p className="error-text" role="status">
          {lastSyncSummary.errorMessage} ({lastSyncSummary.completedAt})
        </p>
      )}

      <p className="status-footnote">{t.footnote}</p>
      {localStorageError && (
        <p className="error-text" role="alert">
          {localStorageError}
        </p>
      )}
      {healthError && (
        <p className="error-text" role="status">
          {t.healthErrorPrefix} ({healthError})
        </p>
      )}
    </section>
  );
}
