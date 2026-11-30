import {
  PRE_M7_SCREENING_FLAG,
  PRE_M7_SCREENING_LABEL,
  SCREENING_LABEL_MAX_LENGTH
} from '../../server/validation/syncValidation';
import type { DemoScreeningEvaluation, ScreeningFlag } from '../types/growth';

export const DEMO_SCREENING_DISCLAIMER_TITLE = 'DEMO ONLY — NOT FOR CLINICAL USE';
export const DEMO_SCREENING_DISCLAIMER_SUBTEXT =
  'Synthetic UI demonstration only. No clinical classification or WHO growth standards are implemented.';

export const DEMO_OK_SCREENING_LABEL =
  'DEMO ONLY — NOT FOR CLINICAL USE (No Demo Alert Flagged)';
export const DEMO_REVIEW_SCREENING_LABEL =
  'DEMO ONLY — NOT FOR CLINICAL USE (Synthetic Demo Alert Active)';

export interface DemoScreeningInput {
  demoReviewRequested: boolean;
}

/**
 * Pure deterministic M7 evaluator driven strictly by Q1 Option B (explicit UI demo toggle).
 * Contains zero WHO growth standards, clinical classifications, or numeric anthropometric cutoffs.
 */
export function evaluateDemoScreening(
  input: DemoScreeningInput
): DemoScreeningEvaluation {
  if (input.demoReviewRequested) {
    return {
      screeningFlag: 'demo_review',
      screeningLabel: DEMO_REVIEW_SCREENING_LABEL,
      disclaimerTitle: DEMO_SCREENING_DISCLAIMER_TITLE,
      disclaimerText: DEMO_SCREENING_DISCLAIMER_SUBTEXT,
      triggerReason:
        'Triggered by explicit "Mark for Demo Review" UI demo toggle (non-clinical workflow simulation).',
      isAlert: true
    };
  }

  return {
    screeningFlag: 'demo_ok',
    screeningLabel: DEMO_OK_SCREENING_LABEL,
    disclaimerTitle: DEMO_SCREENING_DISCLAIMER_TITLE,
    disclaimerText: DEMO_SCREENING_DISCLAIMER_SUBTEXT,
    triggerReason: 'Default synthetic demo state (demo alert toggle off).',
    isAlert: false
  };
}

/**
 * Validates screeningFlag and screeningLabel against M5/M6 legacy compatibility ('unscreened')
 * and M7 ('demo_ok' | 'demo_review') rules aligned with server/validation/syncValidation.ts.
 */
export function validateClientScreeningMetadata(
  screeningFlag: unknown,
  screeningLabel: unknown
):
  | { ok: true; value: { screeningFlag: ScreeningFlag; screeningLabel: string } }
  | { ok: false; error: string } {
  if (
    screeningFlag !== PRE_M7_SCREENING_FLAG &&
    screeningFlag !== 'demo_ok' &&
    screeningFlag !== 'demo_review'
  ) {
    return {
      ok: false,
      error: 'screeningFlag must be "unscreened", "demo_ok", or "demo_review".'
    };
  }

  if (typeof screeningLabel !== 'string') {
    return { ok: false, error: 'screeningLabel must be a string.' };
  }

  if (screeningLabel.length > SCREENING_LABEL_MAX_LENGTH) {
    return {
      ok: false,
      error: `screeningLabel must be ${SCREENING_LABEL_MAX_LENGTH} characters or fewer.`
    };
  }

  if (screeningFlag === PRE_M7_SCREENING_FLAG) {
    if (screeningLabel !== PRE_M7_SCREENING_LABEL) {
      return {
        ok: false,
        error: 'Unscreened pre-M7 records must preserve PRE_M7_SCREENING_LABEL.'
      };
    }
    return {
      ok: true,
      value: {
        screeningFlag: PRE_M7_SCREENING_FLAG,
        screeningLabel: PRE_M7_SCREENING_LABEL
      }
    };
  }

  if (
    screeningLabel.trim().length === 0 ||
    !screeningLabel.includes('DEMO ONLY')
  ) {
    return {
      ok: false,
      error: 'Screened M7 records must include a non-empty screeningLabel containing "DEMO ONLY".'
    };
  }

  return {
    ok: true,
    value: {
      screeningFlag,
      screeningLabel
    }
  };
}

/**
 * Derives UI presentation metadata cleanly for any persisted M5–M7 GrowthRecord.
 */
export function describePersistedScreening(
  screeningFlag: ScreeningFlag,
  screeningLabel: string
): {
  badgeLabel: string;
  pillClass: string;
  isAlert: boolean;
  isUnscreenedLegacy: boolean;
  displayLabel: string;
  disclaimerTitle: string;
  disclaimerText: string;
} {
  if (screeningFlag === 'demo_review') {
    return {
      badgeLabel: 'DEMO ALERT',
      pillClass: 'screening-pill-demo_review',
      isAlert: true,
      isUnscreenedLegacy: false,
      displayLabel: screeningLabel,
      disclaimerTitle: DEMO_SCREENING_DISCLAIMER_TITLE,
      disclaimerText: DEMO_SCREENING_DISCLAIMER_SUBTEXT
    };
  }

  if (screeningFlag === 'demo_ok') {
    return {
      badgeLabel: 'DEMO CLEAR',
      pillClass: 'screening-pill-demo_ok',
      isAlert: false,
      isUnscreenedLegacy: false,
      displayLabel: screeningLabel,
      disclaimerTitle: DEMO_SCREENING_DISCLAIMER_TITLE,
      disclaimerText: DEMO_SCREENING_DISCLAIMER_SUBTEXT
    };
  }

  return {
    badgeLabel: 'LEGACY UNSCREENED',
    pillClass: 'screening-pill-unscreened',
    isAlert: false,
    isUnscreenedLegacy: true,
    displayLabel: screeningLabel,
    disclaimerTitle: DEMO_SCREENING_DISCLAIMER_TITLE,
    disclaimerText: DEMO_SCREENING_DISCLAIMER_SUBTEXT
  };
}
