import type { GrowthRecord, QueueSyncCounts } from '../types/growth';

export interface SummaryStripMetrics {
  totalSaved: number;
  pendingSync: number;
  syncFailed: number;
  demoAlerts: number;
}

/**
 * Computes read-only header summary counts without mutating stored records.
 */
export function computeSummaryStripMetrics(
  records: ReadonlyArray<Pick<GrowthRecord, 'screeningFlag'>>,
  queueCounts: Pick<QueueSyncCounts, 'total' | 'pendingSync' | 'syncFailed'>
): SummaryStripMetrics {
  let demoAlerts = 0;
  for (const record of records) {
    if (record.screeningFlag === 'demo_review') {
      demoAlerts += 1;
    }
  }

  return {
    totalSaved: queueCounts.total,
    pendingSync: queueCounts.pendingSync,
    syncFailed: queueCounts.syncFailed,
    demoAlerts
  };
}
