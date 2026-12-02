import type { EnvironmentalAnalysisData } from '../types/reportSectionTypes';

/**
 * DDR dataset tabs inside Environmental Due Diligence. Colors match the backend
 * screenshot legend (ENV_DATASET_TABS in screenshot_section_config.py).
 */
export const DATASET_TABS = [
  {
    id: 'state-species',
    label: 'State T&E Species',
    title: 'State Threatened & Endangered Species',
    block: 'state_species_analysis',
    defaultBufferMiles: 5,
    colors: { state_species: { color: '#AB47BC', label: 'State-Listed Species / Habitat' } },
  },
  {
    id: 'mining',
    label: 'Mining & Minerals',
    title: 'Mine & Mineral Review',
    block: 'mining_analysis',
    defaultBufferMiles: 2,
    colors: {
      mine: { color: '#8D6E63', label: 'Mine' },
      mineral_resource: { color: '#FFB300', label: 'Mineral Resource Site (MRDS)' },
    },
  },
  {
    id: 'oil-gas-wells',
    label: 'Oil & Gas Wells',
    title: 'Oil & Gas Wells',
    block: 'oil_gas_wells_analysis',
    defaultBufferMiles: 1,
    colors: { oil_gas_well: { color: '#E91E63', label: 'Oil / Gas Well' } },
  },
  {
    id: 'water-wells',
    label: 'Water Wells',
    title: 'Water Wells',
    block: 'water_wells_analysis',
    defaultBufferMiles: 5,
    colors: { water_well: { color: '#1E88E5', label: 'Water Well' } },
  },
] as const satisfies ReadonlyArray<{
  id: string;
  label: string;
  title: string;
  block: keyof EnvironmentalAnalysisData;
  /** Search radius the backend uses when the payload carries none (screenshot_section_config BUFFER_MILES). */
  defaultBufferMiles: number;
  colors: Record<string, { color: string; label: string }>;
}>;

export type DatasetTabDef = (typeof DATASET_TABS)[number];

export const datasetTabById = (id: string): DatasetTabDef | undefined =>
  DATASET_TABS.find((tab) => tab.id === id);

/** Map features of every dataset in a tab block. */
export const datasetTabFeatures = (data: EnvironmentalAnalysisData | undefined, tab: DatasetTabDef): any[] =>
  (data?.[tab.block]?.datasets ?? []).flatMap((dataset) => dataset.features ?? []);
