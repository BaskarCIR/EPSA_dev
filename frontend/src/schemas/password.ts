import { z } from 'zod';

/** Matches PasswordResetPage and Firebase minimum password length. */
export const PASSWORD_MIN_LENGTH = 6;

export const passwordSchema = z
  .string()
  .min(1, 'Please enter a password.')
  .min(
    PASSWORD_MIN_LENGTH,
    `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`
  );

export const confirmPasswordSchema = (password: string) =>
  z
    .string()
    .min(1, 'Please confirm your password.')
    .refine((value) => value === password, 'Passwords do not match.');

export function validatePassword(value: string): {
  ok: true;
} | {
  ok: false;
  message: string;
} {
  const result = passwordSchema.safeParse(value);
  if (result.success) return { ok: true };
  return {
    ok: false,
    message: result.error.issues[0]?.message ?? 'Invalid password.',
  };
}
