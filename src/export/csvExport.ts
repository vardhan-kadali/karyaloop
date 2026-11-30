import type { GrowthRecord } from '../types/growth';

export const CSV_UTF8_BOM = '\uFEFF';

/**
 * Exact canonical 13 CSV headers mandated by SPEC.md Section 7 and DECISIONS.md ADR-012.
 */
export const CSV_HEADERS = [
  'id',
  'childName',
  'ageMonths',
  'ageInputValue',
  'ageInputUnit',
  'weightKg',
  'heightCm',
  'language',
  'inputMode',
  'confirmedAt',
  'syncStatus',
  'screeningFlag',
  'screeningLabel'
] as const;

export type CsvColumnName = (typeof CSV_HEADERS)[number];

/**
 * Matches cells starting directly with =, +, -, @, tab, or CR, or starting after any
 * leading whitespace (spaces, tabs, newlines, NBSP, vertical whitespace).
 */
const FORMULA_INJECTION_PREFIX_PATTERN = /^\s*[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula-injection payloads by prefixing an apostrophe (')
 * before RFC 4180 double-quote escaping. Preserves Telugu, Hindi, and English characters.
 */
export function sanitizeCsvFormulaCell(rawValue: string): string {
  if (rawValue.length === 0) {
    return rawValue;
  }
  if (FORMULA_INJECTION_PREFIX_PATTERN.test(rawValue)) {
    return `'${rawValue}`;
  }
  return rawValue;
}

/**
 * Applies formula-injection protection followed by RFC 4180 CSV escaping.
 */
export function escapeCsvField(
  value: string | number | null | undefined
): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = sanitizeCsvFormulaCell(raw);
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function pad2(num: number): string {
  return String(num).padStart(2, '0');
}

/**
 * Formats deterministic UTC filename per SPEC.md Section 7:
 * karyaloop-demo-records-YYYYMMDD-HHmm.csv
 */
export function formatCsvFilename(now: Date = new Date()): string {
  const safeDate = Number.isNaN(now.getTime()) ? new Date() : now;
  const year = safeDate.getUTCFullYear();
  const month = pad2(safeDate.getUTCMonth() + 1);
  const day = pad2(safeDate.getUTCDate());
  const hour = pad2(safeDate.getUTCHours());
  const minute = pad2(safeDate.getUTCMinutes());
  return `karyaloop-demo-records-${year}${month}${day}-${hour}${minute}.csv`;
}

function serializeFiniteNumber(value: number): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

export function serializeGrowthRecordToCsvCells(
  record: GrowthRecord
): string[] {
  return [
    record.id,
    record.childName,
    serializeFiniteNumber(record.ageMonths),
    serializeFiniteNumber(record.ageInputValue),
    record.ageInputUnit,
    serializeFiniteNumber(record.weightKg),
    serializeFiniteNumber(record.heightCm),
    record.language,
    record.inputMode,
    record.confirmedAt,
    record.syncStatus,
    record.screeningFlag,
    record.screeningLabel
  ];
}

export interface CsvBuildResult {
  csvContent: string;
  headerLine: string;
  rowCount: number;
}

/**
 * Builds a complete UTF-8 BOM CSV string from locally stored GrowthRecords without
 * modifying or omitting any passed record. Safely outputs BOM + headers for 0 records.
 */
export function buildGrowthRecordsCsv(
  records: readonly GrowthRecord[]
): CsvBuildResult {
  const headerLine = CSV_HEADERS.map(escapeCsvField).join(',');
  const rowLines = records.map((record) =>
    serializeGrowthRecordToCsvCells(record).map(escapeCsvField).join(',')
  );

  const body =
    rowLines.length > 0
      ? [headerLine, ...rowLines].join('\r\n')
      : headerLine;

  return {
    csvContent: `${CSV_UTF8_BOM}${body}`,
    headerLine,
    rowCount: records.length
  };
}

/**
 * Triggers an offline browser CSV download cleanly using Blob + temporary anchor URL.
 */
export function triggerCsvBrowserDownload(
  csvContent: string,
  filename: string
): boolean {
  if (
    typeof document === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';

  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    document.body.removeChild(link);
    setTimeout(() => {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(objectUrl);
      }
    }, 1000);
  }
  return true;
}
