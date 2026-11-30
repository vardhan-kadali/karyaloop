import {
  applyQuickTabToFilter,
  computeRecordsTabCounts,
  getActiveQuickTab,
  hasActiveRecordFilters,
  type LanguageFilter,
  type RecordsFilterState,
  type RecordsQuickTab,
  type ScreeningStatusFilter,
  type SyncStatusFilter
} from '../export/recordsQuery';
import type { AppUiTranslations } from '../i18n/translations';
import { describePersistedScreening } from '../screening/demoScreening';
import type {
  GrowthRecord,
  LocalStorageHealthStatus,
  QueueSyncCounts
} from '../types/growth';

interface LocalRecordsCardProps {
  records: GrowthRecord[];
  filteredRecords: GrowthRecord[];
  filters: RecordsFilterState;
  filterSummary: string;
  queueCounts: QueueSyncCounts;
  localStorageStatus: LocalStorageHealthStatus;
  localStorageError: string | null;
  exportNotice: string | null;
  activeCorrectionId: string | null;
  isSavingDraft: boolean;
  t: AppUiTranslations['records'];
  queueLabels: Pick<
    AppUiTranslations['readiness'],
    'pending' | 'syncing' | 'synced' | 'retryableFailed' | 'actionRequired'
  >;
  onFilterChange: (nextFilters: RecordsFilterState) => void;
  onResetFilters: () => void;
  onPrintRegister: () => void;
  onExportCsv: (scope: 'all' | 'filtered') => void;
  onStartCorrection: (record: GrowthRecord) => void;
}

const LANGUAGE_SHORT: Record<GrowthRecord['language'], string> = {
  en: 'English',
  te: 'Telugu',
  hi: 'Hindi'
};

const QUICK_TAB_KEYS: RecordsQuickTab[] = [
  'all',
  'pending_sync',
  'synced',
  'sync_failed',
  'demo_alert'
];

export function LocalRecordsCard({
  records,
  filteredRecords,
  filters,
  filterSummary,
  queueCounts,
  localStorageStatus,
  localStorageError,
  exportNotice,
  activeCorrectionId,
  isSavingDraft,
  t,
  queueLabels,
  onFilterChange,
  onResetFilters,
  onPrintRegister,
  onExportCsv,
  onStartCorrection
}: LocalRecordsCardProps) {
  const filtersActive = hasActiveRecordFilters(filters);
  const tabCounts = computeRecordsTabCounts(records);
  const activeTab = getActiveQuickTab(filters);

  return (
    <section className="card-panel" aria-labelledby="local-records-heading">
      <div className="panel-header">
        <h2 id="local-records-heading">{t.heading}</h2>
        <span className="mode-badge" role="status" aria-live="polite">
          {localStorageStatus === 'checking'
            ? t.loadingBadge
            : localStorageStatus === 'error'
              ? t.errorBadge
              : `${queueCounts.total} (${queueCounts.pendingSync} ${queueLabels.pending}, ${queueCounts.synced} ${queueLabels.synced})`}
        </span>
      </div>

      <p className="panel-hint">{t.offlineFootnote}</p>

      <div className="sync-queue-bar" aria-label={t.heading}>
        <span>
          {queueLabels.pending}: <strong>{queueCounts.pendingSync}</strong>
        </span>
        <span>
          {queueLabels.syncing}: <strong>{queueCounts.syncing}</strong>
        </span>
        <span>
          {queueLabels.synced}: <strong>{queueCounts.synced}</strong>
        </span>
        <span>
          {queueLabels.retryableFailed}: <strong>{queueCounts.retryableFailed}</strong>
        </span>
        <span>
          {queueLabels.actionRequired}: <strong>{queueCounts.nonRetryableFailed}</strong>
        </span>
      </div>

      <div className="records-toolbar" role="region" aria-label={t.searchLabel}>
        <div className="field-group">
          <label htmlFor="records-search-input">{t.searchLabel}</label>
          <div className="input-with-unit">
            <input
              id="records-search-input"
              type="search"
              className="text-input"
              value={filters.query}
              onChange={(event) =>
                onFilterChange({ ...filters, query: event.target.value })
              }
              placeholder={t.searchPlaceholder}
            />
            {filters.query.length > 0 && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onFilterChange({ ...filters, query: '' })}
              >
                {t.clearSearchBtn}
              </button>
            )}
          </div>
        </div>

        <div className="segmented-row" role="group" aria-label={t.quickTabs.all}>
          {QUICK_TAB_KEYS.map((tabKey) => {
            const isSelected = activeTab === tabKey;
            return (
              <button
                key={tabKey}
                type="button"
                className={`toggle-pill ${isSelected ? 'toggle-pill-active' : ''}`}
                aria-pressed={isSelected}
                onClick={() => onFilterChange(applyQuickTabToFilter(filters, tabKey))}
              >
                {t.quickTabs[tabKey]} ({tabCounts[tabKey]})
              </button>
            );
          })}
        </div>

        <div className="records-filter-grid">
          <div className="field-group">
            <label htmlFor="filter-language">{t.languageFilterLabel}</label>
            <select
              id="filter-language"
              className="text-input"
              value={filters.language}
              onChange={(event) =>
                onFilterChange({
                  ...filters,
                  language: event.target.value as LanguageFilter
                })
              }
            >
              <option value="all">{t.allLanguages}</option>
              <option value="en">English (en)</option>
              <option value="te">Telugu (te)</option>
              <option value="hi">Hindi (hi)</option>
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="filter-sync-status">{t.syncStatusFilterLabel}</label>
            <select
              id="filter-sync-status"
              className="text-input"
              value={filters.syncStatus}
              onChange={(event) =>
                onFilterChange({
                  ...filters,
                  syncStatus: event.target.value as SyncStatusFilter
                })
              }
            >
              <option value="all">{t.allSyncStates}</option>
              <option value="pending_sync">{t.quickTabs.pending_sync}</option>
              <option value="syncing">{t.syncStatusLabels.syncing}</option>
              <option value="synced">{t.quickTabs.synced}</option>
              <option value="sync_failed">{t.quickTabs.sync_failed}</option>
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="filter-screening">{t.screeningFilterLabel}</label>
            <select
              id="filter-screening"
              className="text-input"
              value={filters.screeningStatus}
              onChange={(event) =>
                onFilterChange({
                  ...filters,
                  screeningStatus: event.target.value as ScreeningStatusFilter
                })
              }
            >
              <option value="all">{t.allScreeningStates}</option>
              <option value="demo_review">{t.screeningDemoReview}</option>
              <option value="demo_ok">{t.screeningDemoOk}</option>
              <option value="unscreened">{t.screeningUnscreened}</option>
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="filter-date-from">{t.dateFromLabel}</label>
            <input
              id="filter-date-from"
              type="date"
              className="text-input"
              value={filters.dateFrom}
              onChange={(event) =>
                onFilterChange({ ...filters, dateFrom: event.target.value })
              }
            />
          </div>

          <div className="field-group">
            <label htmlFor="filter-date-to">{t.dateToLabel}</label>
            <input
              id="filter-date-to"
              type="date"
              className="text-input"
              value={filters.dateTo}
              onChange={(event) =>
                onFilterChange({ ...filters, dateTo: event.target.value })
              }
            />
          </div>
        </div>

        <div className="records-export-actions">
          <button type="button" className="btn-secondary" onClick={onPrintRegister}>
            {t.printBtn} ({filteredRecords.length})
          </button>

          {filtersActive ? (
            <>
              <button
                type="button"
                className="btn-primary"
                onClick={() => onExportCsv('filtered')}
              >
                {t.exportFilteredBtn} ({filteredRecords.length})
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => onExportCsv('all')}
              >
                {t.exportAllBtn} ({records.length})
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn-primary"
              onClick={() => onExportCsv('all')}
            >
              {t.exportCsvBtn} ({records.length})
            </button>
          )}

          <button
            type="button"
            className="btn-secondary"
            disabled={!filtersActive}
            onClick={onResetFilters}
          >
            {t.clearFiltersBtn}
          </button>
        </div>

        <p className="field-hint" role="status" aria-live="polite">
          {t.showingPrefix} <strong>{filteredRecords.length}</strong> {t.showingOf}{' '}
          <strong>{records.length}</strong> {t.storedRecordsLabel} &middot; {filterSummary}
        </p>

        {exportNotice && (
          <p className="info-banner" role="status" aria-live="polite">
            {exportNotice}
          </p>
        )}
      </div>

      {localStorageError && (
        <p className="error-summary" role="alert">
          {localStorageError}
        </p>
      )}

      {records.length === 0 ? (
        <div className="pending-review-box">
          <p className="pending-summary">{t.noRecordsYet}</p>
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="pending-review-box" role="status" aria-live="polite">
          <p className="pending-summary">{t.noMatchingRecords}</p>
          <div className="action-row">
            <button type="button" className="btn-secondary" onClick={onResetFilters}>
              {t.resetFiltersBtn}
            </button>
          </div>
        </div>
      ) : (
        <ul className="local-records-list" aria-label={t.heading}>
          {filteredRecords.map((rec) => {
            const requiresManualCorrection =
              rec.syncStatus === 'sync_failed' && rec.syncRetryable === false;
            const isBeingCorrected = activeCorrectionId === rec.id;
            const screeningInfo = describePersistedScreening(
              rec.screeningFlag,
              rec.screeningLabel
            );

            return (
              <li key={rec.id} className="local-record-card">
                <div className="local-record-header">
                  <strong>{rec.childName}</strong>
                  <div className="local-record-badges">
                    <span className={`screening-pill ${screeningInfo.pillClass}`}>
                      {screeningInfo.badgeLabel} ({rec.screeningFlag})
                    </span>
                    <span className={`sync-pill sync-pill-${rec.syncStatus}`}>
                      {t.syncStatusLabels[rec.syncStatus]} ({rec.syncStatus})
                    </span>
                  </div>
                </div>

                {screeningInfo.isAlert && (
                  <div className="demo-alert-banner" role="note" aria-label={screeningInfo.disclaimerTitle}>
                    <strong>{screeningInfo.disclaimerTitle}</strong>
                    <p className="banner-subtext">{screeningInfo.displayLabel}</p>
                    <p className="field-hint">{screeningInfo.disclaimerText}</p>
                  </div>
                )}

                <dl className="review-grid">
                  <div className="review-item">
                    <dt>{t.ageLabel}</dt>
                    <dd>
                      {rec.ageMonths} mo ({rec.ageInputValue} {rec.ageInputUnit})
                    </dd>
                  </div>
                  <div className="review-item">
                    <dt>{t.weightHeightLabel}</dt>
                    <dd>
                      {rec.weightKg} kg &middot; {rec.heightCm} cm
                    </dd>
                  </div>
                  <div className="review-item">
                    <dt>{t.confirmationLabel}</dt>
                    <dd>
                      {rec.confirmationMethod === 'voice'
                        ? `voice ("${rec.confirmationKeyword ?? ''}")`
                        : 'Yes button tap'}
                    </dd>
                  </div>
                  <div className="review-item">
                    <dt>{t.sourceLangLabel}</dt>
                    <dd>
                      {rec.inputMode} &middot; {LANGUAGE_SHORT[rec.language]}
                    </dd>
                  </div>
                  <div className="review-item">
                    <dt>{t.retriesLabel}</dt>
                    <dd>{rec.retryCount}</dd>
                  </div>
                  <div className="review-item">
                    <dt>{t.syncedAtLabel}</dt>
                    <dd className="mono-text">{rec.syncedAt ?? t.notSyncedYet}</dd>
                  </div>
                  <div className="review-item review-item-wide">
                    <dt>{t.timestampsUuidLabel}</dt>
                    <dd className="mono-text">
                      {rec.id} &middot; created {rec.createdAt} &middot; updated {rec.updatedAt}
                    </dd>
                  </div>
                  <div className="review-item review-item-wide">
                    <dt>{t.screeningNoticeLabel}</dt>
                    <dd>
                      {screeningInfo.displayLabel} &middot; {screeningInfo.disclaimerText} &middot;
                      isDemoData: {String(rec.isDemoData)}
                    </dd>
                  </div>
                </dl>

                {rec.syncStatus === 'sync_failed' && (
                  <div
                    className={
                      requiresManualCorrection
                        ? 'sync-failure-box sync-nonretryable-box'
                        : 'sync-failure-box sync-retryable-box'
                    }
                    role="status"
                  >
                    <div className="sync-failure-meta">
                      <strong>
                        {requiresManualCorrection ? t.nonRetryableTitle : t.retryableTitle}
                      </strong>
                      {rec.lastSyncFailureCode && (
                        <span className="mono-text">{rec.lastSyncFailureCode}</span>
                      )}
                    </div>
                    <p className="banner-subtext">
                      {rec.lastSyncError ?? 'Synchronization failed.'}
                    </p>
                    {requiresManualCorrection && (
                      <div className="confirm-actions-row">
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={isSavingDraft || isBeingCorrected}
                          onClick={() => onStartCorrection(rec)}
                        >
                          {isBeingCorrected ? t.editingInFormBtn : t.correctFailedBtn}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
