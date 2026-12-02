import { z } from 'zod';
import { isValidPhoneNumber } from 'react-phone-number-input';

export const phoneNumberSchema = z
  .string()
  .min(1, 'Phone number is required.')
  .refine(
    (value) => isValidPhoneNumber(value),
    'Please enter a valid phone number (include country code).'
  );

export function validatePhoneNumber(value: string): {
  ok: true;
  value: string;
} | {
  ok: false;
  message: string;
} {
  const result = phoneNumberSchema.safeParse(value);
  if (result.success) {
    return { ok: true, value: result.data };
  }
  return {
    ok: false,
    message: result.error.issues[0]?.message ?? 'Invalid phone number.',
  };
}
