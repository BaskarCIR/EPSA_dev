import { validateNonEmptyTrimmed } from './common';
import { emailSchema } from './email';
import { validatePhoneNumber } from './phone';

export type UserProfileField =
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phoneNumber'
  | 'organizationName';

export type UserProfileFieldErrors = Partial<Record<UserProfileField, string>>;

export function validateUserProfileFields(data: {
  firstName: string;
  lastName: string;
  email?: string;
  phoneNumber?: string;
  organizationName?: string;
  requireEmail?: boolean;
  requirePhone?: boolean;
  requireOrganization?: boolean;
}): UserProfileFieldErrors {
  const errors: UserProfileFieldErrors = {};

  const first = validateNonEmptyTrimmed(data.firstName, 'First name');
  if (!first.ok) errors.firstName = first.message;

  const last = validateNonEmptyTrimmed(data.lastName, 'Last name');
  if (!last.ok) errors.lastName = last.message;

  if (data.email !== undefined && data.requireEmail !== false) {
    const emailResult = emailSchema.safeParse(data.email);
    if (!emailResult.success) {
      errors.email = emailResult.error.issues[0]?.message ?? 'Invalid email.';
    }
  }

  if (data.phoneNumber !== undefined && (data.requirePhone || data.phoneNumber.trim())) {
    const phone = validatePhoneNumber(data.phoneNumber);
    if (!phone.ok) errors.phoneNumber = phone.message;
  }

  if (data.organizationName !== undefined && data.requireOrganization) {
    const org = validateNonEmptyTrimmed(data.organizationName, 'Organization name');
    if (!org.ok) errors.organizationName = org.message;
  }

  return errors;
}

const ORG_NAME_MIN_WORDS = 2;
const ORG_NAME_MIN_SINGLE_WORD_LEN = 12;

/** Reject short abbreviations / acronyms (e.g. "CIR", "DOT"). Require full organization name. */
export function isOrganizationAbbreviation(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= ORG_NAME_MIN_WORDS) return false;
  if (words.length === 1 && words[0].length >= ORG_NAME_MIN_SINGLE_WORD_LEN) return false;
  // Single short token (often an acronym)
  if (words.length === 1 && /^[A-Za-z0-9&.-]+$/.test(words[0]) && words[0].length <= 8) {
    return true;
  }
  return words.length < ORG_NAME_MIN_WORDS;
}

export function validateOrganizationName(name: string): { ok: true; value: string } | { ok: false; message: string } {
  const base = validateNonEmptyTrimmed(name, 'Organization name');
  if (!base.ok) return base;
  if (isOrganizationAbbreviation(base.value)) {
    return {
      ok: false,
      message: 'Enter your full organization name, not an abbreviation (e.g. use "Cleantech Industry Resources" instead of "CIR").',
    };
  }
  return { ok: true, value: base.value };
}
