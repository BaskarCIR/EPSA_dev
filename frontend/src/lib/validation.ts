import type { ZodError } from 'zod';

/** First human-readable message from a Zod error (field-level forms). */
export function firstZodErrorMessage(error: ZodError): string {
  return error.issues[0]?.message ?? 'Validation failed.';
}

export type FieldErrors<T extends string> = Partial<Record<T, string>>;

/** Clear a single field error when the user edits that field. */
export function clearFieldError<T extends string>(
  errors: FieldErrors<T>,
  field: T
): FieldErrors<T> {
  if (!errors[field]) return errors;
  const next = { ...errors };
  delete next[field];
  return next;
}
