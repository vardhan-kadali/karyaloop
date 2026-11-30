import type { AppUiTranslations } from '../i18n/translations';
import type { GrowthRecord, LocalStorageHealthStatus, QueueSyncCounts } from '../types/growth';
import { computeSummaryStripMetrics } from '../utils/summaryMetrics';

interface SummaryStripProps {
  records: ReadonlyArray<GrowthRecord>;
  queueCounts: QueueSyncCounts;
  localStorageStatus: LocalStorageHealthStatus;
  t: AppUiTranslations['summary'];
}

export function SummaryStrip({
  records,
  queueCounts,
  localStorageStatus,
  t
}: SummaryStripProps) {
  const unavailable = localStorageStatus !== 'ready';
  const metrics = computeSummaryStripMetrics(records, queueCounts);

  return (
    <section className="summary-strip" role="region" aria-label={t.regionLabel}>
      <div className="summary-strip-header">
        <h2>{t.heading}</h2>
        <span className="summary-demo-tag">{t.demoAlertsHint}</span>
      </div>

      <dl className="summary-strip-grid">
        <div className="summary-tile summary-tile-neutral">
          <dt>{t.totalSaved}</dt>
          <dd>{unavailable ? t.checkingValue : metrics.totalSaved}</dd>
        </div>

        <div className="summary-tile summary-tile-warn">
          <dt>{t.pendingSync}</dt>
          <dd>{unavailable ? t.checkingValue : metrics.pendingSync}</dd>
        </div>

        <div className="summary-tile summary-tile-err">
          <dt>{t.syncFailed}</dt>
          <dd>{unavailable ? t.checkingValue : metrics.syncFailed}</dd>
        </div>

        <div className="summary-tile summary-tile-alert">
          <dt>{t.demoAlerts}</dt>
          <dd>{unavailable ? t.checkingValue : metrics.demoAlerts}</dd>
        </div>
      </dl>
    </section>
  );
}
