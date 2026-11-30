import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildGrowthRecordsCsv,
  CSV_HEADERS,
  CSV_UTF8_BOM,
  escapeCsvField,
  formatCsvFilename,
  sanitizeCsvFormulaCell
} from '../src/export/csvExport';
import {
  buildPrintRegisterModel,
  PRINT_REGISTER_DISCLAIMER_TEXT,
  PRINT_REGISTER_DISCLAIMER_TITLE,
  PRINT_REGISTER_TITLE
} from '../src/export/printRegister';
import {
  applyQuickTabToFilter,
  computeRecordsTabCounts,
  describeActiveFilters,
  filterLocalRecords,
  getActiveQuickTab,
  INITIAL_RECORDS_FILTER,
  matchesRecordSearch
} from '../src/export/recordsQuery';
import {
  DEMO_OK_SCREENING_LABEL,
  DEMO_REVIEW_SCREENING_LABEL
} from '../src/screening/demoScreening';
import { createKaryaLoopDb, KARYALOOP_DB_NAME, type KaryaLoopDB } from '../src/storage/db';
import {
  listLocalGrowthRecords,
  PRE_M7_SCREENING_FLAG,
  PRE_M7_SCREENING_LABEL,
  saveCorrectedRecord
} from '../src/storage/growthStorage';
import type { GrowthRecord } from '../src/types/growth';

const ID_1 = '11111111-1111-4111-8111-111111111111';
const ID_2 = '22222222-2222-4222-8222-222222222222';
const ID_3 = '33333333-3333-4333-8333-333333333333';
const ID_4 = '44444444-4444-4444-8444-444444444444';

const openedDbs: KaryaLoopDB[] = [];

function makeFakeDb(factory = new IDBFactory()): KaryaLoopDB {
  const db = createKaryaLoopDb(KARYALOOP_DB_NAME, {
    indexedDB: factory,
    IDBKeyRange
  });
  openedDbs.push(db);
  return db;
}

afterEach(() => {
  while (openedDbs.length > 0) {
    openedDbs.pop()!.close();
  }
});

function makeRecord(overrides: Partial<GrowthRecord> = {}): GrowthRecord {
  return {
    id: ID_1,
    childName: 'Demo Ananya',
    ageMonths: 36,
    ageInputValue: 3,
    ageInputUnit: 'years',
    weightKg: 12.4,
    heightCm: 92.5,
    language: 'en',
    inputMode: 'typed',
    rawTranscript: 'Demo Ananya 3 years 12.4 kg 92.5 cm',
    confirmationMethod: 'button',
    confirmationKeyword: null,
    confirmedAt: '2026-11-29T08:15:30.000Z',
    screeningFlag: 'demo_ok',
    screeningLabel: DEMO_OK_SCREENING_LABEL,
    syncStatus: 'pending_sync',
    retryCount: 0,
    lastSyncError: null,
    lastSyncFailureCode: null,
    syncRetryable: true,
    createdAt: '2026-11-29T08:15:30.000Z',
    updatedAt: '2026-11-29T08:15:30.000Z',
    syncedAt: null,
    isDemoData: true,
    ...overrides
  };
}

function makeSampleRecords(): GrowthRecord[] {
  return [
    makeRecord({
      id: ID_4,
      childName: 'అనన్య డెమో',
      ageMonths: 24,
      ageInputValue: 2,
      ageInputUnit: 'years',
      weightKg: 11.5,
      heightCm: 84,
      language: 'te',
      inputMode: 'sample_clip',
      rawTranscript: 'అనన్య డెమో రెండు సంవత్సరాలు పదకొండున్నర కిలోలు 84 సెంమీ',
      confirmationMethod: 'voice',
      confirmationKeyword: 'అవును',
      confirmedAt: '2026-11-29T10:30:00.000Z',
      screeningFlag: 'demo_review',
      screeningLabel: DEMO_REVIEW_SCREENING_LABEL,
      syncStatus: 'pending_sync',
      createdAt: '2026-11-29T10:30:00.000Z',
      updatedAt: '2026-11-29T10:30:00.000Z'
    }),
    makeRecord({
      id: ID_3,
      childName: 'आरव शर्मा',
      ageMonths: 18,
      ageInputValue: 18,
      ageInputUnit: 'months',
      weightKg: 10.2,
      heightCm: 79,
      language: 'hi',
      inputMode: 'voice',
      rawTranscript: 'आरव शर्मा अठारह महीने 10.2 किलो 79 सेमी',
      confirmationMethod: 'voice',
      confirmationKeyword: 'हाँ',
      confirmedAt: '2026-11-28T11:45:00.000Z',
      screeningFlag: 'demo_ok',
      screeningLabel: DEMO_OK_SCREENING_LABEL,
      syncStatus: 'synced',
      syncedAt: '2026-11-28T11:46:00.000Z',
      createdAt: '2026-11-28T11:45:00.000Z',
      updatedAt: '2026-11-28T11:45:00.000Z'
    }),
    makeRecord({
      id: ID_2,
      childName: 'Ravi Kumar',
      ageMonths: 42,
      ageInputValue: 3.5,
      ageInputUnit: 'years',
      weightKg: 14.1,
      heightCm: 97,
      language: 'en',
      inputMode: 'typed',
      rawTranscript: 'Ravi Kumar 3.5 years 14.1 kg 97 cm',
      confirmedAt: '2026-11-27T06:00:00.000Z',
      screeningFlag: 'demo_review',
      screeningLabel: DEMO_REVIEW_SCREENING_LABEL,
      syncStatus: 'sync_failed',
      retryCount: 1,
      lastSyncError: 'STALE_RECORD on server',
      lastSyncFailureCode: 'STALE_RECORD',
      syncRetryable: false,
      createdAt: '2026-11-27T06:00:00.000Z',
      updatedAt: '2026-11-27T06:00:00.000Z'
    }),
    makeRecord({
      id: ID_1,
      childName: 'Legacy Sita',
      ageMonths: 12,
      ageInputValue: 12,
      ageInputUnit: 'months',
      weightKg: 9.0,
      heightCm: 74,
      language: 'en',
      inputMode: 'typed',
      rawTranscript: 'Legacy Sita 12 months 9 kg 74 cm',
      confirmedAt: '2026-11-25T09:10:00.000Z',
      screeningFlag: PRE_M7_SCREENING_FLAG,
      screeningLabel: PRE_M7_SCREENING_LABEL,
      syncStatus: 'synced',
      syncedAt: '2026-11-25T09:11:00.000Z',
      createdAt: '2026-11-25T09:10:00.000Z',
      updatedAt: '2026-11-25T09:10:00.000Z'
    })
  ];
}

/**
 * Simple RFC 4180 parser for verifying CSV round-trip fidelity (quoted commas, quotes, newlines).
 */
function parseCsvRowsForTest(rawCsv: string): string[][] {
  const withoutBom = rawCsv.startsWith(CSV_UTF8_BOM)
    ? rawCsv.slice(CSV_UTF8_BOM.length)
    : rawCsv;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < withoutBom.length; i += 1) {
    const ch = withoutBom[i];
    if (inQuotes) {
      if (ch === '"' && withoutBom[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && withoutBom[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

describe('M8 Search & Multi-Criteria Filtering', () => {
  it('1. matches exact, partial, case-insensitive, ID, age, language, date, and Unicode Telugu/Hindi text', () => {
    const records = makeSampleRecords();

    // Empty / whitespace matches everything cleanly
    expect(records.every((r) => matchesRecordSearch(r, ''))).toBe(true);
    expect(records.every((r) => matchesRecordSearch(r, '   '))).toBe(true);

    // Case-insensitive exact & partial childName matches
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: 'ravi kumar' }).map((r) => r.id)).toEqual([ID_2]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: 'SITA' }).map((r) => r.id)).toEqual([ID_1]);

    // Telugu and Hindi Unicode childName & transcript matching
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: 'అనన్య' }).map((r) => r.id)).toEqual([ID_4]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: 'పదకొండున్నర' }).map((r) => r.id)).toEqual([ID_4]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: 'आरव' }).map((r) => r.id)).toEqual([ID_3]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: 'अठारह' }).map((r) => r.id)).toEqual([ID_3]);

    // Record UUID, canonical/entered age, language name, and UTC date search
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: '33333333-3333' }).map((r) => r.id)).toEqual([ID_3]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: '42 mo' }).map((r) => r.id)).toEqual([ID_2]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: '3.5 years' }).map((r) => r.id)).toEqual([ID_2]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: 'telugu' }).map((r) => r.id)).toEqual([ID_4]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: '2026-11-28' }).map((r) => r.id)).toEqual([ID_3]);

    // No matches yields empty array cleanly
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, query: 'no-such-child-xyz' })).toEqual([]);
  });

  it('2. filters by language, syncStatus, screeningFlag, date range, quick tabs, and preserves order without mutating', () => {
    const records = makeSampleRecords();
    const frozenSnapshot = JSON.stringify(records);

    expect(computeRecordsTabCounts(records)).toEqual({
      all: 4,
      pending_sync: 1,
      synced: 2,
      sync_failed: 1,
      demo_alert: 2
    });

    // Quick tabs preserve search & language while toggling status/screening presets
    const baseWithLang = { ...INITIAL_RECORDS_FILTER, language: 'en' as const };
    const demoAlertState = applyQuickTabToFilter(baseWithLang, 'demo_alert');
    expect(getActiveQuickTab(demoAlertState)).toBe('demo_alert');
    expect(filterLocalRecords(records, demoAlertState).map((r) => r.id)).toEqual([ID_2]);

    // Individual filters
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, language: 'hi' }).map((r) => r.id)).toEqual([ID_3]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, syncStatus: 'synced' }).map((r) => r.id)).toEqual([ID_3, ID_1]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, screeningStatus: 'unscreened' }).map((r) => r.id)).toEqual([ID_1]);
    expect(filterLocalRecords(records, { ...INITIAL_RECORDS_FILTER, screeningStatus: 'demo_review' }).map((r) => r.id)).toEqual([ID_4, ID_2]);

    // Date range filtering (inclusive UTC bounds & inverted range safety)
    expect(
      filterLocalRecords(records, {
        ...INITIAL_RECORDS_FILTER,
        dateFrom: '2026-11-27',
        dateTo: '2026-11-28'
      }).map((r) => r.id)
    ).toEqual([ID_3, ID_2]);
    expect(
      filterLocalRecords(records, {
        ...INITIAL_RECORDS_FILTER,
        dateFrom: '2026-11-29',
        dateTo: '2026-11-25'
      })
    ).toEqual([]);

    // Combined search + language + screening filter (Telugu & Hindi)
    const combinedTe = {
      ...INITIAL_RECORDS_FILTER,
      query: 'డెమో',
      language: 'te' as const,
      screeningStatus: 'demo_review' as const
    };
    expect(filterLocalRecords(records, combinedTe).map((r) => r.id)).toEqual([ID_4]);
    expect(describeActiveFilters(combinedTe)).toContain('Language: te');

    const combinedHi = {
      ...INITIAL_RECORDS_FILTER,
      query: 'शर्मा',
      language: 'hi' as const,
      screeningStatus: 'demo_ok' as const
    };
    expect(filterLocalRecords(records, combinedHi).map((r) => r.id)).toEqual([ID_3]);

    // Strictly read-only
    expect(JSON.stringify(records)).toBe(frozenSnapshot);
  });
});

describe('M8 CSV Export, Formula-Injection Guard & Unicode Integrity', () => {
  it('3. handles zero records cleanly with UTF-8 BOM, exact 13 SPEC/ADR-012 headers, and deterministic filenames', () => {
    const emptyRes = buildGrowthRecordsCsv([]);
    expect(emptyRes.rowCount).toBe(0);
    expect(emptyRes.csvContent.startsWith(CSV_UTF8_BOM)).toBe(true);
    expect(emptyRes.headerLine).toBe(
      'id,childName,ageMonths,ageInputValue,ageInputUnit,weightKg,heightCm,language,inputMode,confirmedAt,syncStatus,screeningFlag,screeningLabel'
    );
    expect(CSV_HEADERS).toHaveLength(13);

    const parsedEmpty = parseCsvRowsForTest(emptyRes.csvContent);
    expect(parsedEmpty).toEqual([[...CSV_HEADERS]]);

    const filename = formatCsvFilename(new Date('2026-11-29T07:05:00.000Z'));
    expect(filename).toBe('karyaloop-demo-records-20261129-0705.csv');
  });

  it('4. preserves Telugu/Hindi scripts, RFC 4180 quotes/commas/newlines, exact age/timestamps, and never omits rows', () => {
    const records: GrowthRecord[] = [
      makeRecord({
        id: ID_4,
        childName: 'అనన్య, "జూనియర్"\nదయచేసి చూడండి',
        ageMonths: 30,
        ageInputValue: 2.5,
        ageInputUnit: 'years',
        weightKg: 11.5,
        heightCm: 88.2,
        language: 'te',
        inputMode: 'sample_clip',
        confirmedAt: '2026-11-29T10:30:00.000Z',
        syncStatus: 'pending_sync',
        screeningFlag: 'demo_review',
        screeningLabel: DEMO_REVIEW_SCREENING_LABEL
      }),
      makeRecord({
        id: ID_3,
        childName: 'आरव शर्मा',
        ageMonths: 18,
        ageInputValue: 18,
        ageInputUnit: 'months',
        weightKg: 10.2,
        heightCm: 79,
        language: 'hi',
        inputMode: 'voice',
        confirmedAt: '2026-11-28T11:45:00.123Z',
        syncStatus: 'synced',
        screeningFlag: 'demo_ok',
        screeningLabel: DEMO_OK_SCREENING_LABEL
      }),
      makeRecord({
        id: ID_1,
        childName: 'Legacy Baby',
        screeningFlag: PRE_M7_SCREENING_FLAG,
        screeningLabel: PRE_M7_SCREENING_LABEL
      })
    ];

    const built = buildGrowthRecordsCsv(records);
    expect(built.rowCount).toBe(3);
    expect(built.csvContent.startsWith(CSV_UTF8_BOM)).toBe(true);

    const parsed = parseCsvRowsForTest(built.csvContent);
    expect(parsed).toHaveLength(4);
    expect(parsed[0]).toEqual([...CSV_HEADERS]);

    expect(parsed[1]).toEqual([
      ID_4,
      'అనన్య, "జూనియర్"\nదయచేసి చూడండి',
      '30',
      '2.5',
      'years',
      '11.5',
      '88.2',
      'te',
      'sample_clip',
      '2026-11-29T10:30:00.000Z',
      'pending_sync',
      'demo_review',
      DEMO_REVIEW_SCREENING_LABEL
    ]);
    expect(parsed[2][1]).toBe('आरव शर्मा');
    expect(parsed[2][9]).toBe('2026-11-28T11:45:00.123Z');
    expect(parsed[3][11]).toBe('unscreened');
    expect(parsed[3][12]).toBe(PRE_M7_SCREENING_LABEL);
  });

  it('5. neutralizes CSV formula injection across =, +, -, @, tab, CR, leading whitespace, and multiline payloads', () => {
    const vectors: Array<[string, string]> = [
      ['=SUM(A1:A5)', "'=SUM(A1:A5)"],
      ['+1+1', "'+1+1"],
      ['-2+3', "'-2+3"],
      ['@SUM(1,2)', "'@SUM(1,2)"],
      ['\tcmd|calc', "'\tcmd|calc"],
      ['\rcmd|calc', "'\rcmd|calc"],
      ['   =HYPERLINK("http://evil")', `'   =HYPERLINK("http://evil")`],
      [' \t+cmd', "' \t+cmd"],
      ['  \r-cmd', "'  \r-cmd"],
      ['\n=1+1', "'\n=1+1"],
      ['\u00A0@calc', "'\u00A0@calc"]
    ];

    for (const [input, expectedSanitized] of vectors) {
      expect(sanitizeCsvFormulaCell(input)).toBe(expectedSanitized);
      const escaped = escapeCsvField(input);
      // Confirm exported cell opens safely cleanly inside quotes if multiline/comma or raw escaped prefix
      expect(escaped.startsWith("'") || escaped.startsWith("\"'")).toBe(true);
    }

    // Safe regular Telugu, Hindi, numeric, and DEMO strings remain unprefixed
    expect(sanitizeCsvFormulaCell('Demo అనన్య')).toBe('Demo అనన్య');
    expect(sanitizeCsvFormulaCell('डेमो राम')).toBe('डेमो राम');
    expect(sanitizeCsvFormulaCell('12.5')).toBe('12.5');
    expect(sanitizeCsvFormulaCell(DEMO_REVIEW_SCREENING_LABEL)).toBe(DEMO_REVIEW_SCREENING_LABEL);

    // Embedded multi-line dangerous text stays confined inside a single RFC 4180 cell
    const trickyRecord = makeRecord({
      childName: '  =IMPORTXML("x")',
      screeningLabel: 'DEMO ONLY — Line1\n=CMD()'
    });
    const csvRes = buildGrowthRecordsCsv([trickyRecord]);
    const parsedRows = parseCsvRowsForTest(csvRes.csvContent);
    expect(parsedRows).toHaveLength(2);
    expect(parsedRows[1][1]).toBe(`'  =IMPORTXML("x")`);
    expect(parsedRows[1][12]).toBe('DEMO ONLY — Line1\n=CMD()');
  });
});

describe('M8 Print Register Preparation & Strict Read-Only IndexedDB Safety', () => {
  it('6. builds non-clinical A4 register view-models for empty and populated multi-language sets', () => {
    const emptyModel = buildPrintRegisterModel({
      visibleRecords: [],
      totalLocalCount: 0,
      filterSummary: 'All local records (unfiltered)',
      printedAt: new Date('2026-11-29T12:00:00.000Z')
    });
    expect(emptyModel.title).toBe(PRINT_REGISTER_TITLE);
    expect(emptyModel.disclaimerTitle).toBe(PRINT_REGISTER_DISCLAIMER_TITLE);
    expect(emptyModel.disclaimerText).toBe(PRINT_REGISTER_DISCLAIMER_TEXT);
    expect(emptyModel.isEmpty).toBe(true);
    expect(emptyModel.rows).toEqual([]);
    expect(emptyModel.printedAtDisplay).toBe('2026-11-29 12:00:00 UTC');

    const longName = 'Demo Long Telugu Child Name అనన్య వెంకటలక్ష్మి '.repeat(3).trim();
    const records = [
      makeRecord({
        id: ID_4,
        childName: longName,
        language: 'te',
        screeningFlag: 'demo_review',
        screeningLabel: DEMO_REVIEW_SCREENING_LABEL,
        createdAt: '2026-11-29T10:30:00.000Z'
      }),
      makeRecord({
        id: ID_1,
        childName: 'Legacy Baby',
        language: 'hi',
        screeningFlag: PRE_M7_SCREENING_FLAG,
        screeningLabel: PRE_M7_SCREENING_LABEL,
        syncStatus: 'synced',
        createdAt: '2026-11-25T09:10:00.000Z'
      })
    ];

    const populated = buildPrintRegisterModel({
      visibleRecords: records,
      totalLocalCount: 4,
      filterSummary: 'Search: "Demo"',
      printedAt: new Date('2026-11-29T12:00:00.000Z')
    });
    expect(populated.isEmpty).toBe(false);
    expect(populated.shownCount).toBe(2);
    expect(populated.totalLocalCount).toBe(4);
    expect(populated.filterSummary).toBe('Search: "Demo"');
    expect(populated.rows[0]).toEqual({
      id: ID_4,
      childName: longName,
      ageDisplay: '36 mo (3 years)',
      weightDisplay: '12.4 kg',
      heightDisplay: '92.5 cm',
      entryDateDisplay: '2026-11-29 10:30:00 UTC',
      languageDisplay: 'Telugu (te)',
      syncStatusDisplay: 'Pending Sync (pending_sync)',
      screeningBadge: 'DEMO ALERT',
      screeningDisplay: DEMO_REVIEW_SCREENING_LABEL,
      isAlert: true
    });
    expect(populated.rows[1].screeningBadge).toBe('LEGACY UNSCREENED');

    // Never include clinical classification words
    const clinicalTerms = /\b(underweight|stunted|wasted|sam|mam|z-score|diagnosis)\b/i;
    expect(clinicalTerms.test(populated.title)).toBe(false);
    expect(clinicalTerms.test(populated.disclaimerText)).toBe(false);
    for (const row of populated.rows) {
      expect(clinicalTerms.test(row.screeningDisplay)).toBe(false);
    }
  });

  it('7. keeps Dexie records completely unmodified across search, filter, print, and CSV export and preserves M6 correction', async () => {
    const db = makeFakeDb();
    const samples = makeSampleRecords();
    await db.records.bulkPut(samples);

    const beforeRecords = await listLocalGrowthRecords(db);
    const beforeSnapshot = JSON.stringify(beforeRecords);

    // Run full M8 read-only pipeline
    const filtered = filterLocalRecords(beforeRecords, {
      ...INITIAL_RECORDS_FILTER,
      screeningStatus: 'demo_review'
    });
    const fullCsv = buildGrowthRecordsCsv(beforeRecords);
    const filteredCsv = buildGrowthRecordsCsv(filtered);
    const printModel = buildPrintRegisterModel({
      visibleRecords: filtered,
      totalLocalCount: beforeRecords.length,
      filterSummary: 'Screening: demo_review'
    });

    expect(fullCsv.rowCount).toBe(4);
    expect(filteredCsv.rowCount).toBe(2);
    expect(printModel.shownCount).toBe(2);

    // IndexedDB must remain byte-for-byte untouched
    const afterRecords = await listLocalGrowthRecords(db);
    expect(JSON.stringify(afterRecords)).toBe(beforeSnapshot);

    // M6 correction safeguard still works independently on failed record ID_2
    const failedOriginal = afterRecords.find((r) => r.id === ID_2)!;
    const corrected: GrowthRecord = {
      ...failedOriginal,
      weightKg: 14.6,
      rawTranscript: 'Ravi Kumar 3.5 years 14.6 kg 97 cm',
      confirmedAt: '2026-11-29T13:00:00.000Z',
      updatedAt: '2026-11-29T13:00:00.000Z',
      syncStatus: 'pending_sync',
      lastSyncError: null,
      lastSyncFailureCode: null,
      syncRetryable: true
    };
    const savedCorrection = await saveCorrectedRecord(db, corrected, {
      id: failedOriginal.id,
      createdAt: failedOriginal.createdAt,
      updatedAt: failedOriginal.updatedAt
    });
    expect(savedCorrection.syncStatus).toBe('pending_sync');
    expect(savedCorrection.weightKg).toBe(14.6);
  });
});
