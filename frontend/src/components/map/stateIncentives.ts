/**
 * State Energy Incentives layer (Market Intelligence → Incentives).
 *
 * One GeoJSON fill of state polygons coloured by `incentive_count`: the number of
 * Solar and BESS programs in the state, each program counted once. Loaded from the
 * authenticated `/state-incentives/map/*` endpoints. Programs whose technology is
 * blank in the source data apply to both and show as "Solar + BESS".
 * Clicking a state opens StateIncentivesLargePopup (popup/StateIncentivesLargePopup.tsx).
 */
import { apiClient } from '@/lib/api';
import type { Expression } from 'mapbox-gl';

export type IncentiveTechnology = 'solar' | 'bess';

export const INCENTIVES_LAYER_KEY = 'incentives';
export const INCENTIVES_SOURCE_ID = 'incentives';
export const INCENTIVES_FILL_LAYER_ID = 'incentives-fill';
export const INCENTIVES_OUTLINE_LAYER_ID = 'incentives-outline';

/** Colour steps by number of programs; shared by the layer paint and the legend. */
export const INCENTIVE_COLOR_STEPS: Array<{ min: number; color: string; label: string }> = [
  { min: 0, color: '#E5E7EB', label: 'No programs' },
  { min: 1, color: '#C7E9C0', label: '1–2 programs' },
  { min: 3, color: '#74C476', label: '3–5 programs' },
  { min: 6, color: '#31A354', label: '6–10 programs' },
  { min: 11, color: '#006D2C', label: '11+ programs' },
];

/** Mapbox `step` expression over `incentive_count` built from INCENTIVE_COLOR_STEPS. */
export const incentiveFillColor = (): Expression => {
  const [first, ...rest] = INCENTIVE_COLOR_STEPS;
  return ['step', ['coalesce', ['get', 'incentive_count'], 0], first.color, ...rest.flatMap((s) => [s.min, s.color])];
};

export const INCENTIVE_LEGEND_ITEMS = INCENTIVE_COLOR_STEPS.map(({ color, label }) => ({ color, label }));

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface IncentiveProgram {
  name: string | null;
  technology: string;
  incentive_type: string | null;
  status: string | null;
  website: string | null;
  /** Every table column except state_name, in table order. */
  columns: Record<string, JsonValue>;
  /** The full raw_data object. */
  raw_data: Record<string, JsonValue>;
}

export interface StatePrograms {
  state_code: string;
  state_name: string | null;
  technologies: IncentiveTechnology[];
  programs: IncentiveProgram[];
  message: string | null;
}

// The polygons never change during a session; keep the one response.
let geojsonCache: Promise<GeoJSON.FeatureCollection> | null = null;

/** State polygons with the number of Solar and BESS programs (each program once). */
export function fetchIncentivesGeojson(): Promise<GeoJSON.FeatureCollection> {
  if (!geojsonCache) {
    const pending = apiClient
      .get<GeoJSON.FeatureCollection>('/state-incentives/map/geojson', {
        params: { technology: ['solar', 'bess'] },
        paramsSerializer: { indexes: null }, // technology=solar&technology=bess
      })
      .then(({ data }) => data);
    pending.catch(() => {
      geojsonCache = null; // let a later toggle retry
    });
    geojsonCache = pending;
  }
  return geojsonCache;
}

export async function fetchStatePrograms(stateCode: string, technology: IncentiveTechnology): Promise<StatePrograms> {
  const { data } = await apiClient.get<StatePrograms>('/state-incentives/map/programs', {
    params: { state: stateCode, technology },
  });
  return data;
}
