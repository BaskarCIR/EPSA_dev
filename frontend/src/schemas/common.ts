import { z } from 'zod';

/** Rejects empty and whitespace-only strings (HTML `required` allows spaces). */
export function nonEmptyTrimmedSchema(label: string) {
  return z
    .string()
    .transform((value) => value.trim())
    .pipe(
      z.string().min(1, `${label} cannot be empty.`)
    );
}

export function validateNonEmptyTrimmed(
  value: string,
  label: string
): { ok: true; value: string } | { ok: false; message: string } {
  const result = nonEmptyTrimmedSchema(label).safeParse(value);
  if (result.success) {
    return { ok: true, value: result.data };
  }
  return {
    ok: false,
    message: result.error.issues[0]?.message ?? `${label} cannot be empty.`,
  };
}
