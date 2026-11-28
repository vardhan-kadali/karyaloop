import type { HealthPayload } from '../types/growth';

export type ApiReachability = 'checking' | 'reachable' | 'unreachable';

interface SystemReadinessCardProps {
  apiStatus: ApiReachability;
  health: HealthPayload | null;
  healthError: string | null;
  browserOnline: boolean;
  onRefresh: () => void;
}

export function SystemReadinessCard({
  apiStatus,
  health,
  healthError,
  browserOnline,
  onRefresh
}: SystemReadinessCardProps) {
  const storageLabel =
    health === null
      ? apiStatus === 'checking'
        ? 'Checking...'
        : 'Unavailable'
      : health.storage.ready
        ? `Ready (${health.storage.recordCount})`
        : 'Not ready (M6)';

  const llmLabel =
    health === null
      ? apiStatus === 'checking'
        ? 'Checking...'
        : 'Unavailable'
      : health.llm.status;

  return (
    <section className="status-card" aria-label="System Status">
      <div className="status-header">
        <h2>System Readiness</h2>
        <button type="button" className="refresh-btn" onClick={onRefresh}>
          Refresh
        </button>
      </div>

      <dl className="status-grid">
        <div className="status-item">
          <dt>API</dt>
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
              ? 'Reachable'
              : apiStatus === 'unreachable'
                ? 'Unreachable'
                : 'Checking...'}
          </dd>
        </div>

        <div className="status-item">
          <dt>Storage</dt>
          <dd className={health?.storage.ready ? 'status-ok' : 'status-warn'}>
            {storageLabel}
          </dd>
        </div>

        <div className="status-item">
          <dt>Optional LLM</dt>
          <dd className={health?.llm.configured ? 'status-ok' : 'status-warn'}>
            {llmLabel}
          </dd>
        </div>

        <div className="status-item">
          <dt>Browser Network (Advisory)</dt>
          <dd className={browserOnline ? 'status-neutral' : 'status-warn'}>
            {browserOnline ? 'Online hint' : 'Offline hint'}
          </dd>
        </div>
      </dl>

      <p className="status-footnote">
        <code>/api/health</code> probes local Express reachability only and does not imply public
        internet access.
      </p>
      {healthError && (
        <p className="error-text" role="alert">
          Health check error: {healthError}
        </p>
      )}
    </section>
  );
}
