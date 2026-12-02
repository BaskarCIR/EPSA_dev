export type SubscriptionFormValues = {
  planType?: string;
  billingStatus?: string;
  isAutoRenew?: boolean;
  isTrial?: boolean;
  memberLimit?: number | string;
  period?: string;
  price?: number | string;
  customPrice?: number | string;
  customCredits?: number | string;
  totalReportLimit?: number | string;
  startDate?: string;
  endDate?: string;
};

export type SubscriptionFieldErrors = Partial<
  Record<
    | 'memberLimit'
    | 'totalReportLimit'
    | 'startDate'
    | 'endDate'
    | 'price'
    | 'customPrice'
    | 'customCredits',
    string
  >
>;

function parsePositiveInt(raw: number | string | undefined, label: string, min = 1): string | null {
  const n = typeof raw === 'string' ? Number(raw.trim()) : Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    return `${label} must be a whole number.`;
  }
  if (n < min) {
    return `${label} must be at least ${min}.`;
  }
  return null;
}

function parseNonNegativeNumber(raw: number | string | undefined, label: string): string | null {
  const n = typeof raw === 'string' ? Number(raw.trim()) : Number(raw);
  if (!Number.isFinite(n)) {
    return `${label} must be a valid number.`;
  }
  if (n < 0) {
    return `${label} cannot be negative.`;
  }
  return null;
}

function parseDateOnly(raw: string | undefined): Date | null {
  if (!raw?.trim()) return null;
  const d = new Date(`${raw.trim()}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function validateSubscriptionForm(
  form: SubscriptionFormValues,
  options?: { skipStripeManagedFields?: boolean }
): { ok: true } | { ok: false; errors: SubscriptionFieldErrors; message: string } {
  const errors: SubscriptionFieldErrors = {};
  const skipStripe = options?.skipStripeManagedFields ?? false;
  const isEnterprise = (form.planType || '').toLowerCase() === 'enterprise';

  if (!skipStripe) {
    const memberErr = parsePositiveInt(form.memberLimit, 'Member limit');
    if (memberErr) errors.memberLimit = memberErr;

    const reportErr = parsePositiveInt(form.totalReportLimit, 'Report limit', 0);
    if (reportErr) errors.totalReportLimit = reportErr;

    const priceErr = parseNonNegativeNumber(form.price, 'Price');
    if (priceErr) errors.price = priceErr;

    const start = parseDateOnly(form.startDate);
    const end = parseDateOnly(form.endDate);

    if (!start) errors.startDate = 'Start date is required and must be valid.';
    if (!end) errors.endDate = 'End date is required and must be valid.';
    if (start && end && end < start) {
      errors.endDate = 'End date must be on or after start date.';
    }
  }

  if (isEnterprise) {
    if (form.customPrice !== undefined && form.customPrice !== '') {
      const customPriceErr = parseNonNegativeNumber(form.customPrice, 'Custom price');
      if (customPriceErr) errors.customPrice = customPriceErr;
    }
    if (form.customCredits !== undefined && form.customCredits !== '') {
      const customCreditsErr = parsePositiveInt(form.customCredits, 'Custom credits', 0);
      if (customCreditsErr) errors.customCredits = customCreditsErr;
    }
  }

  const firstError = Object.values(errors)[0];
  if (firstError) {
    return { ok: false, errors, message: firstError };
  }
  return { ok: true };
}
