import {
  DEMO_SCREENING_DISCLAIMER_SUBTEXT,
  DEMO_SCREENING_DISCLAIMER_TITLE,
  describePersistedScreening
} from '../screening/demoScreening';
import type { GrowthRecord } from '../types/growth';
import { parseStrictUtcMs } from '../utils/growthValidation';

export const PRINT_REGISTER_TITLE =
  'KaryaLoop Anganwadi Growth Register — DEMO PROTOTYPE ONLY (Synthetic Data)';
export const PRINT_REGISTER_DISCLAIMER_TITLE = DEMO_SCREENING_DISCLAIMER_TITLE;
export const PRINT_REGISTER_DISCLAIMER_TEXT = DEMO_SCREENING_DISCLAIMER_SUBTEXT;

const LANGUAGE_PRINT_LABELS: Record<GrowthRecord['language'], string> = {
  en: 'English (en)',
  te: 'Telugu (te)',
  hi: 'Hindi (hi)'
};

const SYNC_STATUS_PRINT_LABELS: Record<GrowthRecord['syncStatus'], string> = {
  pending_sync: 'Pending Sync',
  syncing: 'Syncing',
  synced: 'Synced',
  sync_failed: 'Sync Failed'
};

export interface PrintRegisterRow {
  id: string;
  childName: string;
  ageDisplay: string;
  weightDisplay: string;
  heightDisplay: string;
  entryDateDisplay: string;
  languageDisplay: string;
  syncStatusDisplay: string;
  screeningBadge: string;
  screeningDisplay: string;
  isAlert: boolean;
}

export interface PrintRegisterModel {
  title: string;
  disclaimerTitle: string;
  disclaimerText: string;
  printedAtDisplay: string;
  totalLocalCount: number;
  shownCount: number;
  filterSummary: string;
  isEmpty: boolean;
  rows: PrintRegisterRow[];
}

export function formatPrintTimestampUtc(date: Date | string): string {
  if (typeof date === 'string') {
    const ms = parseStrictUtcMs(date);
    if (ms === null) {
      return date;
    }
    return `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
  }

  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  return `${safeDate.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

/**
 * Pure view-model builder for the offline A4 Anganwadi register print sheet.
 * Preserves DEMO ONLY disclaimers and never classifies records clinically.
 */
export function buildPrintRegisterModel(params: {
  visibleRecords: readonly GrowthRecord[];
  totalLocalCount: number;
  filterSummary?: string;
  printedAt?: Date;
}): PrintRegisterModel {
  const { visibleRecords, totalLocalCount, filterSummary, printedAt } = params;
  const rows: PrintRegisterRow[] = visibleRecords.map((rec) => {
    const screening = describePersistedScreening(
      rec.screeningFlag,
      rec.screeningLabel
    );
    return {
      id: rec.id,
      childName: rec.childName,
      ageDisplay: `${rec.ageMonths} mo (${rec.ageInputValue} ${rec.ageInputUnit})`,
      weightDisplay: `${rec.weightKg} kg`,
      heightDisplay: `${rec.heightCm} cm`,
      entryDateDisplay: formatPrintTimestampUtc(rec.createdAt),
      languageDisplay: LANGUAGE_PRINT_LABELS[rec.language],
      syncStatusDisplay: `${SYNC_STATUS_PRINT_LABELS[rec.syncStatus]} (${rec.syncStatus})`,
      screeningBadge: screening.badgeLabel,
      screeningDisplay: screening.displayLabel,
      isAlert: screening.isAlert
    };
  });

  return {
    title: PRINT_REGISTER_TITLE,
    disclaimerTitle: PRINT_REGISTER_DISCLAIMER_TITLE,
    disclaimerText: PRINT_REGISTER_DISCLAIMER_TEXT,
    printedAtDisplay: formatPrintTimestampUtc(printedAt ?? new Date()),
    totalLocalCount,
    shownCount: rows.length,
    filterSummary: filterSummary?.trim() || 'All local records (unfiltered)',
    isEmpty: rows.length === 0,
    rows
  };
}
