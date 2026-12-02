import { describe, it, expect } from 'vitest';
import {
  validateDisplayNameWithMax,
  isDisplayNameValid,
  PROJECT_DISPLAY_NAME_MAX_LEN,
} from '@/schemas/displayName';

type Case = {
  name: string;
  raw: string;
  maxLen?: number;
  label?: string;
  expectOk: boolean;
  expectTrimmed?: string;
  messageIncludes?: string;
};

const cases: Case[] = [
  { name: 'empty string', raw: '', expectOk: false, messageIncludes: 'cannot be empty' },
  { name: 'whitespace only', raw: '   \t  ', expectOk: false, messageIncludes: 'cannot be empty' },
  {
    name: 'trimmed valid name',
    raw: '  Solar-A_1  ',
    expectOk: true,
    expectTrimmed: 'Solar-A_1',
  },
  {
    name: 'exactly max length',
    raw: 'a'.repeat(PROJECT_DISPLAY_NAME_MAX_LEN),
    expectOk: true,
    expectTrimmed: 'a'.repeat(PROJECT_DISPLAY_NAME_MAX_LEN),
  },
  {
    name: 'over max length',
    raw: 'a'.repeat(PROJECT_DISPLAY_NAME_MAX_LEN + 1),
    expectOk: false,
    messageIncludes: 'at most',
  },
  {
    name: 'slash not allowed',
    raw: 'bad/name',
    expectOk: false,
    messageIncludes: 'hyphens',
  },
  {
    name: 'dot not allowed',
    raw: 'project.v2',
    expectOk: false,
    messageIncludes: 'hyphens',
  },
  {
    name: 'unicode letter allowed',
    raw: 'Café_1',
    expectOk: true,
    expectTrimmed: 'Café_1',
  },
  {
    name: 'emoji not allowed',
    raw: 'Solar☀️',
    expectOk: false,
    messageIncludes: 'hyphens',
  },
  {
    name: 'hyphen and underscore',
    raw: 'my-project_v2',
    expectOk: true,
    expectTrimmed: 'my-project_v2',
  },
  {
    name: 'numbers only',
    raw: '12345',
    expectOk: true,
    expectTrimmed: '12345',
  },
];

describe('validateDisplayNameWithMax', () => {
  it.each(cases)('$name', ({ raw, maxLen, label, expectOk, expectTrimmed, messageIncludes }) => {
    const result = validateDisplayNameWithMax(
      raw,
      maxLen ?? PROJECT_DISPLAY_NAME_MAX_LEN,
      label ?? 'Project name'
    );
    expect(result.ok).toBe(expectOk);
    if (expectOk) {
      expect(result.ok).toBe(true);
      if (result.ok && expectTrimmed !== undefined) {
        expect(result.trimmed).toBe(expectTrimmed);
      }
    } else if (!result.ok && messageIncludes) {
      expect(result.message).toContain(messageIncludes);
    }
  });
});

describe('isDisplayNameValid', () => {
  it('matches validateDisplayNameWithMax for project max length', () => {
    expect(isDisplayNameValid('Valid_Name', PROJECT_DISPLAY_NAME_MAX_LEN)).toBe(true);
    expect(isDisplayNameValid('', PROJECT_DISPLAY_NAME_MAX_LEN)).toBe(false);
    expect(isDisplayNameValid('x'.repeat(26), PROJECT_DISPLAY_NAME_MAX_LEN)).toBe(false);
  });
});
