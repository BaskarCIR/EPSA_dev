/**
 * Types for filter audit and availability in parcel search.
 */

export type FilterStepStatus = "applied" | "skipped" | "stopped" | "disabled";

export interface FilterStepResult {
  key: string;  // unique identifier: 'acreage', 'transmission', 'substation', 'hosting_capacity'
  label: string;  // user-facing name
  status: FilterStepStatus;
  beforeCount: number;
  afterCount: number;
  removedCount: number;
  reason?: string | null;  // explanation when skipped/stopped
  metrics?: Record<string, any> | null;  // e.g. buffer distance used
}

export interface FilterRunSummary {
  initialCount: number;  // parcels in boundary before any filters
  finalCount: number;  // parcels after all filters
  steps: FilterStepResult[];
}

export interface FilterAvailability {
  state: string;
  county: string;
  available: {
    acreage: boolean;
    transmission: boolean;
    substation: boolean;
    hosting_capacity: boolean;
  };
  metadata: {
    acreage?: { notes?: string; lastUpdated?: string | null } | null;
    transmission?: { notes?: string; lastUpdated?: string | null } | null;
    substation?: { notes?: string; lastUpdated?: string | null } | null;
    hosting_capacity?: { notes?: string; lastUpdated?: string | null } | null;
  };
}

// Extended parcel search response with filter summary
export interface ParcelSearchResponseWithAudit {
  type: "FeatureCollection";
  features: any[];
  batch_count?: number;
  metadata?: {
    total_count: number;
    batch_size: number;
  };
  filter_summary?: FilterRunSummary;
}
