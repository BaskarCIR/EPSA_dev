/**
 * BESS distribution report table columns.
 * Identity sticky cols are always shown first; body cols are the curated whitelist only.
 */

/** Always shown first on the unified BESS distribution report table. */
export const BESS_DISTRIBUTION_STICKY_FIELDS = [
  'distance_from_edge',
  'owner_name',
  'category',
] as const;

/**
 * Curated body attributes for BESS report tables (web + PDF).
 * All other raw attributes are omitted from the report section.
 */
export const BESS_DISTRIBUTION_REPORT_FIELDS = [
  'sub_category',
  'distance_to_substation',
  'feeder_circuit_designation_file',
  'feeder_maximum_hosting_capacity_mw',
  'feeder_minimum_hosting_capacity_mw',
  'feeder_queued_dg_mw',
  'feeder_voltage_kv',
  'gridforce_feeder_url',
  'nyiso_load_zone',
  'nyiso_transmission_subzone',
  'operating_company',
  'phases',
  'primary_hosting_capacity_mw',
  'primary_voltage_kv',
  'substation_bank_name',
  'substation_bank_peak_mw',
  'substation_bank_queued_dg_mw',
  'substation_bank_total_dg_mw',
  'transmission_node',
  'notes',
  'feeder1',
] as const;

const STICKY_SET = new Set<string>(BESS_DISTRIBUTION_STICKY_FIELDS);
const REPORT_FIELD_SET = new Set<string>(BESS_DISTRIBUTION_REPORT_FIELDS);

export function buildBessDistributionTableColumns(
  availableKeys: Set<string>,
): string[] {
  const columns: string[] = [];
  for (const key of BESS_DISTRIBUTION_STICKY_FIELDS) {
    if (availableKeys.has(key)) columns.push(key);
  }
  for (const key of BESS_DISTRIBUTION_REPORT_FIELDS) {
    if (STICKY_SET.has(key)) continue;
    if (availableKeys.has(key)) columns.push(key);
  }
  return columns;
}

export function isBessDistributionReportField(key: string): boolean {
  return STICKY_SET.has(key) || REPORT_FIELD_SET.has(key);
}

const BESS_ATTRIBUTE_UNIT_SUFFIXES: Array<{ re: RegExp; unit: string }> = [
  { re: /_mw$/i, unit: '(MW)' },
  { re: /_kw$/i, unit: '(KW)' },
  { re: /_kv$/i, unit: '(KV)' },
];

/** Display-only: `feeder_voltage_kv` → `Feeder Voltage (KV)`. Does not change data keys. */
export function formatBessAttributeLabel(key: string): string {
  let base = key;
  let unitSuffix = '';
  for (const { re, unit } of BESS_ATTRIBUTE_UNIT_SUFFIXES) {
    if (re.test(base)) {
      base = base.replace(re, '');
      unitSuffix = ` ${unit}`;
      break;
    }
  }
  const title = base
    .split('_')
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
  return `${title}${unitSuffix}`;
}
