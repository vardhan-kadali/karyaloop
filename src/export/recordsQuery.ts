import type {
  AppLanguage,
  GrowthRecord,
  ScreeningFlag,
  SyncStatus
} from '../types/growth';
import { parseStrictUtcMs } from '../utils/growthValidation';

export type LanguageFilter = 'all' | AppLanguage;
export type SyncStatusFilter = 'all' | SyncStatus;
export type ScreeningStatusFilter = 'all' | ScreeningFlag;
export type RecordsQuickTab =
  | 'all'
  | 'pending_sync'
  | 'synced'
  | 'sync_failed'
  | 'demo_alert';

export interface RecordsFilterState {
  query: string;
  language: LanguageFilter;
  syncStatus: SyncStatusFilter;
  screeningStatus: ScreeningStatusFilter;
  dateFrom: string;
  dateTo: string;
}

export interface RecordsTabCounts {
  all: number;
  pending_sync: number;
  synced: number;
  sync_failed: number;
  demo_alert: number;
}

export const INITIAL_RECORDS_FILTER: RecordsFilterState = {
  query: '',
  language: 'all',
  syncStatus: 'all',
  screeningStatus: 'all',
  dateFrom: '',
  dateTo: ''
};

const STRICT_DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const LANGUAGE_SEARCH_ALIASES: Record<AppLanguage, string> = {
  en: 'en english',
  te: 'te telugu తెలుగు',
  hi: 'hi hindi हिन्दी हिंदी'
};

function normalizeText(value: string): string {
  return value.normalize('NFKC').toLowerCase();
}

/**
 * Extracts a calendar-valid UTC YYYY-MM-DD entry date key from createdAt,
 * or null if createdAt is malformed. Never throws or mutates input.
 */
export function getRecordEntryDateKey(
  record: Pick<GrowthRecord, 'createdAt'>
): string | null {
  if (parseStrictUtcMs(record.createdAt) === null) {
    return null;
  }
  return record.createdAt.slice(0, 10);
}

function isValidDateKey(rawDate: string): boolean {
  if (!STRICT_DATE_KEY_PATTERN.test(rawDate)) {
    return false;
  }
  return parseStrictUtcMs(`${rawDate}T00:00:00.000Z`) !== null;
}

function buildAgeSearchHaystack(
  record: Pick<GrowthRecord, 'ageMonths' | 'ageInputValue' | 'ageInputUnit'>
): string {
  const inputSingular = record.ageInputUnit === 'years' ? 'year' : 'month';
  return [
    String(record.ageMonths),
    `${record.ageMonths} mo`,
    `${record.ageMonths} month`,
    `${record.ageMonths} months`,
    String(record.ageInputValue),
    `${record.ageInputValue} ${record.ageInputUnit}`,
    `${record.ageInputValue} ${inputSingular}`
  ].join(' | ');
}

/**
 * Case-insensitive NFKC substring search across childName, rawTranscript, record ID,
 * canonical/entered age representations, language codes/names, and UTC entry date.
 */
export function matchesRecordSearch(
  record: GrowthRecord,
  rawQuery: string
): boolean {
  const needle = normalizeText(rawQuery).trim();
  if (needle.length === 0) {
    return true;
  }

  const haystacks = [
    record.childName,
    record.rawTranscript,
    record.id,
    buildAgeSearchHaystack(record),
    LANGUAGE_SEARCH_ALIASES[record.language],
    record.createdAt
  ];

  return haystacks.some((field) => normalizeText(field).includes(needle));
}

export function hasActiveRecordFilters(filters: RecordsFilterState): boolean {
  return (
    filters.query.trim().length > 0 ||
    filters.language !== 'all' ||
    filters.syncStatus !== 'all' ||
    filters.screeningStatus !== 'all' ||
    filters.dateFrom.trim().length > 0 ||
    filters.dateTo.trim().length > 0
  );
}

/**
 * Returns the active preset quick tab matching the current sync/screening filters,
 * or null when a custom filter combination outside the preset tabs is selected.
 */
export function getActiveQuickTab(
  filters: RecordsFilterState
): RecordsQuickTab | null {
  if (filters.syncStatus === 'all' && filters.screeningStatus === 'all') {
    return 'all';
  }
  if (filters.syncStatus === 'pending_sync' && filters.screeningStatus === 'all') {
    return 'pending_sync';
  }
  if (filters.syncStatus === 'synced' && filters.screeningStatus === 'all') {
    return 'synced';
  }
  if (filters.syncStatus === 'sync_failed' && filters.screeningStatus === 'all') {
    return 'sync_failed';
  }
  if (filters.syncStatus === 'all' && filters.screeningStatus === 'demo_review') {
    return 'demo_alert';
  }
  return null;
}

/**
 * Updates syncStatus/screeningStatus for a quick preset tab while keeping query,
 * language, and date bounds intact.
 */
export function applyQuickTabToFilter(
  current: RecordsFilterState,
  tab: RecordsQuickTab
): RecordsFilterState {
  switch (tab) {
    case 'all':
      return { ...current, syncStatus: 'all', screeningStatus: 'all' };
    case 'pending_sync':
      return { ...current, syncStatus: 'pending_sync', screeningStatus: 'all' };
    case 'synced':
      return { ...current, syncStatus: 'synced', screeningStatus: 'all' };
    case 'sync_failed':
      return { ...current, syncStatus: 'sync_failed', screeningStatus: 'all' };
    case 'demo_alert':
      return { ...current, syncStatus: 'all', screeningStatus: 'demo_review' };
  }
}

export function computeRecordsTabCounts(
  records: readonly GrowthRecord[]
): RecordsTabCounts {
  let pending_sync = 0;
  let synced = 0;
  let sync_failed = 0;
  let demo_alert = 0;

  for (const rec of records) {
    if (rec.syncStatus === 'pending_sync') {
      pending_sync += 1;
    } else if (rec.syncStatus === 'synced') {
      synced += 1;
    } else if (rec.syncStatus === 'sync_failed') {
      sync_failed += 1;
    }
    if (rec.screeningFlag === 'demo_review') {
      demo_alert += 1;
    }
  }

  return {
    all: records.length,
    pending_sync,
    synced,
    sync_failed,
    demo_alert
  };
}

/**
 * Read-only deterministic filter preserving the input record ordering without mutating input.
 */
export function filterLocalRecords(
  records: readonly GrowthRecord[],
  filters: RecordsFilterState
): GrowthRecord[] {
  const fromKey = filters.dateFrom.trim();
  const toKey = filters.dateTo.trim();

  if (fromKey.length > 0 && !isValidDateKey(fromKey)) {
    return [];
  }
  if (toKey.length > 0 && !isValidDateKey(toKey)) {
    return [];
  }
  if (fromKey.length > 0 && toKey.length > 0 && fromKey > toKey) {
    return [];
  }

  return records.filter((record) => {
    if (filters.language !== 'all' && record.language !== filters.language) {
      return false;
    }
    if (filters.syncStatus !== 'all' && record.syncStatus !== filters.syncStatus) {
      return false;
    }
    if (
      filters.screeningStatus !== 'all' &&
      record.screeningFlag !== filters.screeningStatus
    ) {
      return false;
    }
    if (fromKey.length > 0 || toKey.length > 0) {
      const entryDate = getRecordEntryDateKey(record);
      if (!entryDate) {
        return false;
      }
      if (fromKey.length > 0 && entryDate < fromKey) {
        return false;
      }
      if (toKey.length > 0 && entryDate > toKey) {
        return false;
      }
    }
    return matchesRecordSearch(record, filters.query);
  });
}

export function describeActiveFilters(filters: RecordsFilterState): string {
  const parts: string[] = [];
  const trimmedQuery = filters.query.trim();
  if (trimmedQuery.length > 0) {
    parts.push(`Search: "${trimmedQuery}"`);
  }
  if (filters.language !== 'all') {
    parts.push(`Language: ${filters.language}`);
  }
  if (filters.syncStatus !== 'all') {
    parts.push(`Sync: ${filters.syncStatus}`);
  }
  if (filters.screeningStatus !== 'all') {
    parts.push(`Screening: ${filters.screeningStatus}`);
  }
  if (filters.dateFrom.trim().length > 0) {
    parts.push(`From: ${filters.dateFrom.trim()}`);
  }
  if (filters.dateTo.trim().length > 0) {
    parts.push(`To: ${filters.dateTo.trim()}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'All local records (unfiltered)';
}
