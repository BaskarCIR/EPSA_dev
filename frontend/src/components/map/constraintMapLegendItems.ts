import type { ConstraintLegendItem } from './ConstraintMapLegend';

/**
 * Constraint map legend entries by constraintType: the on-map legend
 * (GeneratedReportPanel) and the report KMZ export both read these. Keep in
 * step with CONSTRAINT_MAP_LEGEND in the backend's geoprocessing.py, which
 * paints the constraint map KMZ export.
 */
export const CONSTRAINT_MAP_LEGEND: Record<string, ConstraintLegendItem> = {
  buildable: { color: '#FF8C00', label: 'Buildable Area' },
  boundary: { color: '#2563EB', label: 'Project Boundary', isStroke: true },
  exclusion: { color: '#FF6B6B', label: 'Exclusions' },
  federalWetlands: { color: '#0066CC', label: 'Federal Wetlands' },
  localWetlands: { color: '#66B2FF', label: 'Local Wetlands' },
  floodlands: { color: '#87CEEB', label: 'Flood zones' },
  waterBodies: { color: '#0E7490', label: 'Water Bodies' },
  buildings: { color: '#696969', label: 'Buildings' },
  roads: { color: '#FFFFFF', label: 'Roads', isStroke: true },
  transmission: { color: '#FF4500', label: 'Transmission Lines', isStroke: true },
  treeCanopy: { color: '#228B22', label: 'Tree Canopy' },
};
