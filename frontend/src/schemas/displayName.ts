import { z } from 'zod';

/** Max length for project title on map / Firestore (aligned with backend). */
export const PROJECT_DISPLAY_NAME_MAX_LEN = 25;

/** Max length for user-entered report job name (matches backend `epsa_report_jobs.report_name`). */
export const REPORT_DISPLAY_NAME_MAX_LEN = 512;

export const FILENAME_SAFE_DISPLAY_NAME_RULE =
  'Use only letters, numbers, spaces, hyphens (-), and underscores (_).';

export type DisplayNameValidation =
  | { ok: true; trimmed: string }
  | { ok: false; message: string; trimmed: string };

function eachCharFilenameSafe(trimmed: string): boolean {
  for (const c of trimmed) {
    if (c === ' ' || c === '_' || c === '-') continue;
    if (/\p{L}/u.test(c) || /\p{N}/u.test(c)) continue;
    return false;
  }
  return true;
}

function displayNameIssues(
  trimmed: string,
  maxLen: number,
  label: string
): string | null {
  if (!trimmed) return `${label} cannot be empty.`;
  if (trimmed.length > maxLen) {
    return `${label} must be at most ${maxLen} characters.`;
  }
  if (!eachCharFilenameSafe(trimmed)) {
    return `${label} may only include letters, numbers, spaces, hyphens (-), and underscores (_).`;
  }
  return null;
}

/** Zod schema for a trimmed, filename-safe display name with a max length. */
export function displayNameSchema(maxLen: number, label: string) {
  return z
    .string()
    .transform((raw) => raw.trim())
    .superRefine((trimmed, ctx) => {
      const message = displayNameIssues(trimmed, maxLen, label);
      if (message) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message });
      }
    })
    .transform((trimmed) => trimmed);
}

/**
 * Validates a user-visible name for use in filenames (spaces may be stripped later by exporters).
 */
export function validateDisplayNameWithMax(
  raw: string,
  maxLen: number,
  label: string
): DisplayNameValidation {
  const trimmed = raw.trim();
  const message = displayNameIssues(trimmed, maxLen, label);
  if (message) {
    return { ok: false, message, trimmed };
  }
  return { ok: true, trimmed };
}

export function isDisplayNameValid(raw: string, maxLen: number): boolean {
  return validateDisplayNameWithMax(raw, maxLen, 'Name').ok;
}

export const projectDisplayNameSchema = displayNameSchema(
  PROJECT_DISPLAY_NAME_MAX_LEN,
  'Project name'
);

export const reportDisplayNameSchema = displayNameSchema(
  REPORT_DISPLAY_NAME_MAX_LEN,
  'Report name'
);
