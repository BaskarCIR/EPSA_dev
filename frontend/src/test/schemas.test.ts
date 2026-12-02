import { describe, it, expect } from 'vitest';
import { emailSchema } from '@/schemas/email';
import { validatePhoneNumber } from '@/schemas/phone';
import { validatePassword, PASSWORD_MIN_LENGTH } from '@/schemas/password';
import { validateEmailList } from '@/schemas/email';
import { validateNonEmptyTrimmed } from '@/schemas/common';
import { validateOtp } from '@/schemas/otp';
import { validateSubscriptionForm } from '@/schemas/subscription';
import { validateUserProfileFields, validateOrganizationName, isOrganizationAbbreviation } from '@/schemas/userProfile';

describe('email', () => {
  it('rejects malformed addresses', () => {
    expect(emailSchema.safeParse('not-an-email').success).toBe(false);
    expect(emailSchema.safeParse('a@b.com').success).toBe(true);
  });
});

describe('phone', () => {
  it('requires E.164 valid numbers', () => {
    expect(validatePhoneNumber('').ok).toBe(false);
    expect(validatePhoneNumber('+14155552671').ok).toBe(true);
    expect(validatePhoneNumber('not-a-phone').ok).toBe(false);
  });
});

describe('password', () => {
  it(`requires at least ${PASSWORD_MIN_LENGTH} characters`, () => {
    expect(validatePassword('').ok).toBe(false);
    expect(validatePassword('12345').ok).toBe(false);
    expect(validatePassword('123456').ok).toBe(true);
  });
});

describe('email list', () => {
  it('flags invalid addresses', () => {
    const bad = validateEmailList('good@example.com, not-an-email');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.invalidEmail).toBe('not-an-email');
  });
});

describe('nonEmptyTrimmed', () => {
  it('rejects whitespace-only', () => {
    expect(validateNonEmptyTrimmed('   ', 'Name').ok).toBe(false);
    expect(validateNonEmptyTrimmed('  x  ', 'Name').ok).toBe(true);
  });
});

describe('otp', () => {
  it('requires six digits', () => {
    expect(validateOtp('12345').ok).toBe(false);
    expect(validateOtp('123456').ok).toBe(true);
    expect(validateOtp('12ab56').ok).toBe(false);
  });
});

describe('subscription', () => {
  it('rejects invalid limits and date ordering', () => {
    const result = validateSubscriptionForm({
      memberLimit: 'abc',
      totalReportLimit: 10,
      price: '1.00',
      startDate: '2026-06-01',
      endDate: '2026-01-01',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.memberLimit).toBeTruthy();
      expect(result.errors.endDate).toContain('after start');
    }
  });
});

describe('userProfile', () => {
  it('rejects whitespace-only names', () => {
    const errors = validateUserProfileFields({
      firstName: '   ',
      lastName: 'Doe',
      requireOrganization: true,
      organizationName: '   ',
    });
    expect(errors.firstName).toBeTruthy();
    expect(errors.organizationName).toBeTruthy();
  });

  it('rejects organization abbreviations', () => {
    expect(isOrganizationAbbreviation('CIR')).toBe(true);
    expect(isOrganizationAbbreviation('DOT')).toBe(true);
    const result = validateOrganizationName('CIR');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('full organization name');
    }
    expect(validateOrganizationName('Cleantech Industry Resources').ok).toBe(true);
  });
});
