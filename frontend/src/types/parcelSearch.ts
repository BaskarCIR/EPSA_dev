/**
 * Types for geometry-based parcel search (GeoJSON from POST /search-parcels-geojson).
 */

import type { Feature, FeatureCollection, Polygon, MultiPolygon } from "geojson";

/** Properties returned per parcel feature by search-parcels-geojson */
export interface ParcelFeatureProperties {
  objectid: number;
  acres: number;
  owner_name: string | null;
  hosting_capacity_kw: number | null;
}

/** Single parcel feature in the search response (id = objectid) */
export type ParcelFeature = Feature<Polygon | MultiPolygon, ParcelFeatureProperties> & { id: number };

/** GeoJSON FeatureCollection returned by search-parcels-geojson */
export type ParcelSearchResponse = FeatureCollection<Polygon | MultiPolygon, ParcelFeatureProperties>;

/** Metadata returned with first batch (offset=0) for progress bar */
export interface ParcelSearchMetadata {
  total_count: number;
  batch_size: number;
}

/** Response when using pagination (includes batch_count and optional metadata) */
export interface ParcelSearchResponseBatch extends ParcelSearchResponse {
  batch_count?: number;
  metadata?: ParcelSearchMetadata;
}

/** POST /parcel-search/jobs response */
export interface ParcelSearchJobCreateResponse {
  job_id: string;
  reused?: boolean;
}

/** SSE events from GET /parcel-search/jobs/{id}/stream */
export type ParcelSearchStreamEvent =
  | { type: 'status'; status: string; message?: string; pages_total?: number; pages_completed?: number }
  | { type: 'metadata'; total_count: number; filter_summary?: import('./filterAudit').FilterRunSummary }
  | {
      type: 'filter_audit_step';
      step: import('./filterAudit').FilterStepResult;
      step_index: number;
      steps_total: number;
      initialCount?: number;
      finalCount?: number;
      filter_summary?: import('./filterAudit').FilterRunSummary;
    }
  | { type: 'filter_audit_complete'; filter_summary: import('./filterAudit').FilterRunSummary }
  | { type: 'batch'; offset: number; features: ParcelFeature[]; batch_count: number }
  | { type: 'complete'; total_count: number }
  | { type: 'error'; message: string };
