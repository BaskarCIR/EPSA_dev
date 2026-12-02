import { describe, it, expect } from 'vitest';
import {
  shouldShowReportPushDisclaimer,
  setDisclaimerSnooze24h,
  REPORT_PUSH_DISCLAIMER_UNTIL_KEY,
} from '@/utils/reportPushDisclaimer';

function mockStorage(init: Record<string, string> = {}): Storage {
  const m = { ...init };
  return {
    getItem: (k: string) => (k in m ? m[k] : null),
    setItem: (k: string, v: string) => {
      m[k] = v;
    },
    removeItem: (k: string) => {
      delete m[k];
    },
    clear: () => {
      Object.keys(m).forEach((k) => delete m[k]);
    },
    get length() {
      return Object.keys(m).length;
    },
    key: (i: number) => Object.keys(m)[i] ?? null,
  };
}

describe('shouldShowReportPushDisclaimer', () => {
  it('returns true when no snooze is stored (show modal)', () => {
    const s = mockStorage();
    expect(shouldShowReportPushDisclaimer(Date.now(), s)).toBe(true);
  });

  it('returns false while 24h snooze is active (skip modal, open panel)', () => {
    const s = mockStorage({
      [REPORT_PUSH_DISCLAIMER_UNTIL_KEY]: String(Date.now() + 60_000),
    });
    expect(shouldShowReportPushDisclaimer(Date.now(), s)).toBe(false);
  });

  it('returns true after snooze expires', () => {
    const s = mockStorage({
      [REPORT_PUSH_DISCLAIMER_UNTIL_KEY]: String(Date.now() - 1),
    });
    expect(shouldShowReportPushDisclaimer(Date.now(), s)).toBe(true);
  });
});

describe('setDisclaimerSnooze24h', () => {
  it('stores future timestamp', () => {
    const s = mockStorage() as Storage;
    const now = 1_000_000;
    setDisclaimerSnooze24h(s, now);
    const until = Number(s.getItem(REPORT_PUSH_DISCLAIMER_UNTIL_KEY));
    expect(until).toBe(now + 24 * 60 * 60 * 1000);
  });
});
