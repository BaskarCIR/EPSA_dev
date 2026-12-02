import { describe, expect, it } from 'vitest';

import { sortInclusions } from '@/pages/AdminInAppNoticesPage';
import type { PlanNoticeOmission } from '@/lib/entitlements';

function row(value: string, extra: Partial<PlanNoticeOmission> = {}): PlanNoticeOmission {
  return { id: value, kind: 'email', value, ...extra };
}

const asc = { dir: 'asc' } as const;
const desc = { dir: 'desc' } as const;

describe('sortInclusions', () => {
  it('sorts emails alphabetically, ignoring case', () => {
    const rows = [row('Zoe@x.com'), row('adam@x.com'), row('Mia@x.com')];

    const sorted = sortInclusions(rows, { key: 'value', ...asc }).map((r) => r.value);

    expect(sorted).toEqual(['adam@x.com', 'Mia@x.com', 'Zoe@x.com']);
  });

  it('reverses on descending', () => {
    const rows = [row('adam@x.com'), row('Zoe@x.com')];

    const sorted = sortInclusions(rows, { key: 'value', ...desc }).map((r) => r.value);

    expect(sorted).toEqual(['Zoe@x.com', 'adam@x.com']);
  });

  it('sorts by date, not by the date string', () => {
    // String ordering would put 2 Nov before 10 Oct.
    const rows = [
      row('b@x.com', { addedAt: '2026-11-02T00:00:00Z' }),
      row('a@x.com', { addedAt: '2026-10-10T00:00:00Z' }),
    ];

    const sorted = sortInclusions(rows, { key: 'addedAt', ...asc }).map((r) => r.value);

    expect(sorted).toEqual(['a@x.com', 'b@x.com']);
  });

  it('keeps rows with no date last, in both directions', () => {
    // Entries added before addedAt was recorded have none.
    const rows = [
      row('none@x.com'),
      row('dated@x.com', { addedAt: '2026-10-10T00:00:00Z' }),
    ];

    expect(sortInclusions(rows, { key: 'addedAt', ...asc }).map((r) => r.value)).toEqual([
      'dated@x.com',
      'none@x.com',
    ]);
    expect(sortInclusions(rows, { key: 'addedAt', ...desc }).map((r) => r.value)).toEqual([
      'dated@x.com',
      'none@x.com',
    ]);
  });

  it('groups by type when sorting on kind', () => {
    const rows = [row('b@x.com'), row('uid-1', { kind: 'uid' }), row('a@x.com')];

    const sorted = sortInclusions(rows, { key: 'kind', ...asc }).map((r) => r.kind);

    expect(sorted).toEqual(['email', 'email', 'uid']);
  });

  it('does not mutate the array it is given', () => {
    const rows = [row('z@x.com'), row('a@x.com')];

    sortInclusions(rows, { key: 'value', ...asc });

    expect(rows.map((r) => r.value)).toEqual(['z@x.com', 'a@x.com']);
  });
});
