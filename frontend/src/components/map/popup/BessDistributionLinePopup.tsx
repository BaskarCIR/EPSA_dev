import { GroupedProperties } from '../BasePopup';
import { removeEmptyGroups } from '../popupUtils';

const toTitle = (k: string) =>
  k
    .replace(/[_\s]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());

/** Uppercase known engineering units inside parentheses, e.g. (Mw) → (MW). */
const PARENT_UNIT: Record<string, string> = {
  mw: 'MW',
  kw: 'KW',
  kvll: 'KVLL',
  mva: 'MVA',
};

const normalizeParentheticalUnits = (label: string): string =>
  label.replace(/\(([^)]+)\)/g, (_match, inner: string) => {
    const canon = PARENT_UNIT[inner.trim().toLowerCase()];
    return canon ? `(${canon})` : `(${inner.trim()})`;
  });

const RAW_KEY_UNIT_SUFFIXES: Array<{ re: RegExp; unit: string }> = [
  { re: /_kvll$/i, unit: '(KVLL)' },
  { re: /_mva$/i, unit: '(MVA)' },
  { re: /_mw$/i, unit: '(MW)' },
  { re: /_kw$/i, unit: '(KW)' },
];

/** Human label for a raw JSON key: title case + normalized unit suffixes. */
export const labelFromRawKey = (key: string): string => {
  for (const { re, unit } of RAW_KEY_UNIT_SUFFIXES) {
    if (re.test(key)) {
      const base = key.replace(re, '');
      return normalizeParentheticalUnits(`${toTitle(base)} ${unit}`);
    }
  }
  return normalizeParentheticalUnits(toTitle(key));
};

const val = (v: unknown) => (v === null || v === undefined || v === '' ? '-' : v);

const fmtDate = (v: unknown) => {
  const raw = typeof v === 'string' ? v.trim() : v;
  if (raw === undefined || raw === null || raw === '') return '-';

  if (typeof raw === 'number') {
    const ms = raw > 1e12 ? raw : raw * 1000;
    return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric' });
  }
  if (typeof raw === 'string' && /^\d{10,13}$/.test(raw)) {
    const n = parseInt(raw, 10);
    const ms = raw.length >= 13 ? n : n * 1000;
    return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric' });
  }

  const parsed = Date.parse(String(raw));
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toLocaleDateString(undefined, { year: 'numeric', month: 'numeric', day: 'numeric' });
  }
  return val(raw);
};

const hasText = (v: unknown): v is string | number =>
  v !== null && v !== undefined && typeof v !== 'object' && String(v).trim() !== '';

const formatScalar = (label: string, value: unknown): string => {
  if (label.toLowerCase().includes('date')) {
    return String(fmtDate(value));
  }
  if (typeof value === 'string' && /^https?:\/\//i.test(value)) {
    return `<a href="${value}" target="_blank" rel="noopener">${value}</a>`;
  }
  return String(val(value));
};

/**
 * BESS distribution line GetFeatureInfo popup: Site Information from table columns,
 * Other Details from the `raw` jsonb field (same grouping pattern as Distribution Lines).
 */
export const processBessDistributionLineProperties = (properties: Record<string, unknown>): GroupedProperties => {
  let rawFields: Record<string, unknown> = {};
  try {
    const raw = properties.raw;
    if (typeof raw === 'string' && raw.trim().length) {
      rawFields = JSON.parse(raw) as Record<string, unknown>;
    } else if (typeof raw === 'object' && raw !== null) {
      rawFields = raw as Record<string, unknown>;
    }
  } catch {
    rawFields = {};
  }

  const siteInfo: Record<string, string> = {
    'Owner Name': hasText(properties.owner_name) ? String(properties.owner_name) : '-',
    Category: hasText(properties.category) ? toTitle(String(properties.category)) : '-',
  };

  if (hasText(properties.sub_category)) {
    siteInfo['Sub-category'] = toTitle(String(properties.sub_category));
  }

  const otherDetails: Record<string, string> = {};
  Object.entries(rawFields).forEach(([key, value]) => {
    if (value !== null && value !== undefined && typeof value === 'object') {
      return;
    }
    if (!hasText(value) && value !== 0) {
      return;
    }
    const label = labelFromRawKey(key);
    if (label in otherDetails) {
      return;
    }
    otherDetails[label] = formatScalar(label, value);
  });

  return removeEmptyGroups({
    'Site Information': siteInfo,
    'Other Details': otherDetails,
  });
};