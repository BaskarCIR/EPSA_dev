import { z } from 'zod';

export const emailSchema = z
  .string()
  .trim()
  .min(1, 'Email is required.')
  .email('Please enter a valid email address.');

/** Parse comma- or semicolon-separated email lists (share flows). */
export function parseEmailList(raw: string): string[] {
  return raw
    .split(/[,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function validateEmailList(
  raw: string,
  options?: { allowEmpty?: boolean }
): {
  ok: true;
  emails: string[];
} | {
  ok: false;
  message: string;
  invalidEmail?: string;
} {
  const emails = parseEmailList(raw);
  if (emails.length === 0) {
    if (options?.allowEmpty) {
      return { ok: true, emails: [] };
    }
    return { ok: false, message: 'Enter at least one email address.' };
  }

  for (const email of emails) {
    const result = emailSchema.safeParse(email);
    if (!result.success) {
      return {
        ok: false,
        message: `Invalid email: ${email}`,
        invalidEmail: email,
      };
    }
  }

  return { ok: true, emails };
}
