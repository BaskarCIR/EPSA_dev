import { z } from 'zod';

export const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter a valid 6-digit OTP.');

export function validateOtp(value: string): {
  ok: true;
  value: string;
} | {
  ok: false;
  message: string;
} {
  const result = otpSchema.safeParse(value);
  if (result.success) {
    return { ok: true, value: result.data };
  }
  return {
    ok: false,
    message: result.error.issues[0]?.message ?? 'Invalid OTP.',
  };
}
