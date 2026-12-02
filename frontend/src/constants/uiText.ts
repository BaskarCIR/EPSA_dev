/**
 * EPSA UI Text Constants
 * 
 * This file provides a centralized source of truth for UI labels, 
 * acronyms, and standard terminology used across the EPSA application.
 * 
 * RULES:
 * - Acronyms should always be ALL CAPS (e.g., EPSA, AOI, MW, kW, AC, DC)
 * - Units follow engineering format (e.g., kW, MW, kWh, MWh)
 * - Titles and section headers: Title Case
 * - Button labels: Title Case
 * - Descriptions and helper text: Sentence case
 */

// =============================================================================
// STANDARD ACRONYMS DICTIONARY
// =============================================================================

export const ACRONYMS = {
  EPSA: 'EPSA',
  AOI: 'AOI', // Area of Interest (internal technical reference only)
  MW: 'MW',
  kW: 'kW',
  MWh: 'MWh',
  kWh: 'kWh',
  MWp: 'MWp',
  MWac: 'MWac',
  AC: 'AC',
  DC: 'DC',
  HV: 'HV',
  LV: 'LV',
  GIS: 'GIS',
  API: 'API',
  BESS: 'BESS',
  PV: 'PV',
  FEMA: 'FEMA',
  NRHP: 'NRHP',
  T_AND_E: 'T&E',
  FCC: 'FCC',
  ISO: 'ISO',
  AHJ: 'AHJ',
} as const;

// =============================================================================
// PROJECT AREA TERMINOLOGY
// =============================================================================

/**
 * Standard labels for project area references.
 * Use PROJECT_AREA_LABEL instead of "AOI Area" in all UI contexts.
 */
export const PROJECT_AREA = {
  /** Primary label for user-defined project boundaries */
  LABEL: 'Project Area',
  /** Short label for legends and compact displays */
  SHORT_LABEL: 'Project Area',
  /** Description for tooltips */
  DESCRIPTION: 'The user-selected boundary or area for this project',
  /** Plural form */
  LABEL_PLURAL: 'Project Areas',
} as const;

// =============================================================================
// BUTTON LABELS (Title Case)
// =============================================================================

export const BUTTON_LABELS = {
  ADD_TO_PROJECT: 'Add to Project',
  VIEW_REPORT: 'View Report',
  GENERATE_REPORT: 'Generate Report',
  UPLOAD_BOUNDARY: 'Upload Boundary',
  DRAW_AREA: 'Draw Area',
  FIND_PARCEL: 'Find Parcel',
  START_PROJECT: 'Start Project',
  CANCEL: 'Cancel',
  SAVE: 'Save',
  DELETE: 'Delete',
  EDIT: 'Edit',
  CLOSE: 'Close',
  EXPORT_KML: 'Export KML',
  DOWNLOAD_PDF: 'Download PDF',
} as const;

// =============================================================================
// SECTION HEADERS (Title Case)
// =============================================================================

export const SECTION_HEADERS = {
  EXECUTIVE_SUMMARY: 'Executive Summary',
  SITE_LOCATION: 'Site Location',
  PROJECT_AREAS_ANALYZED: 'Project Areas Analyzed',
  LAND_OWNERSHIP: 'Land Ownership',
  ZONING: 'Zoning',
  ELECTRICAL_INFRASTRUCTURE: 'Electrical Infrastructure',
  ENVIRONMENTAL_DUE_DILIGENCE: 'Environmental Due Diligence',
  FINANCIAL_INCENTIVES: 'Financial Incentives',
  SOLAR_RESOURCE_ASSESSMENT: 'Solar Resource Assessment',
  CONSTRAINT_MAP_ANALYSIS: 'Constraint Map Analysis',
  COUNTY_SENTIMENT_ANALYSIS: 'County Sentiment Analysis',
} as const;

// =============================================================================
// MAP LAYER LABELS
// =============================================================================

export const LAYER_LABELS = {
  PROJECT_AREA: 'Project Area',
  EXCLUSION_ZONE: 'Exclusion Zone',
  PARCELS: 'Parcels',
  WETLANDS: 'Wetlands',
  FLOOD_ZONES: 'Flood Zones',
  TRANSMISSION_LINES: 'Transmission Lines',
  SUBSTATIONS: 'Substations',
  SERVICE_TERRITORIES: 'Service Territories',
} as const;

// =============================================================================
// DRAW TOOL LABELS
// =============================================================================

export const DRAW_TOOL = {
  PROJECT_AREA: {
    NAME: 'Project Area',
    DESCRIPTION: 'Draw a project area on the map',
  },
  EXCLUSION_ZONE: {
    NAME: 'Exclusion Zone',
    DESCRIPTION: 'Draw an exclusion zone on the map',
  },
} as const;

// =============================================================================
// LEGEND LABELS
// =============================================================================

export const LEGEND_LABELS = {
  PROJECT_AREA: 'Project Area',
  SITE_LOCATION: 'Site Location',
  PROPERTY_BOUNDARIES: 'Property Boundaries',
} as const;

// =============================================================================
// TOOLTIP TEXT (Sentence case)
// =============================================================================

export const TOOLTIPS = {
  ADD_TO_PROJECT: 'Add this parcel to your project',
  DRAW_PROJECT_AREA: 'Draw a project area on the map',
  DRAW_EXCLUSION: 'Draw an exclusion zone on the map',
  UPLOAD_BOUNDARY: 'Upload a KML or KMZ boundary file',
} as const;

// =============================================================================
// ERROR MESSAGES (Sentence case)
// =============================================================================

export const ERROR_MESSAGES = {
  PARCEL_ADD_FAILED: 'Failed to add parcel to project. Please try again.',
  UPLOAD_FAILED: 'Failed to upload file. Please try again.',
  REPORT_GENERATION_FAILED: 'Failed to generate report. Please try again.',
} as const;

// =============================================================================
// SUCCESS MESSAGES (Sentence case)
// =============================================================================

export const SUCCESS_MESSAGES = {
  PARCEL_ADDED: 'Parcel added to project',
  FILE_UPLOADED: 'File uploaded successfully',
  REPORT_GENERATED: 'Report generated successfully',
} as const;

// =============================================================================
// HELPER TEXT (Sentence case)
// =============================================================================

export const HELPER_TEXT = {
  PROJECT_AREA_INFO: 'Add this parcel to your project and generate a report to view acreage, market value, flood zones, ownership details, and more.',
  UPLOAD_BOUNDARY_INFO: 'Import your own KML or KMZ file.',
  DRAW_AREA_INFO: 'Manually draw your project boundary.',
  FIND_PARCEL_INFO: 'Find and select specific parcels.',
} as const;

// =============================================================================
// TOUR TEXT
// =============================================================================

export const TOUR_TEXT = {
  WELCOME_TITLE: 'Welcome to EPSA!',
  DRAW_TOOLS_DESCRIPTION: 'Mark project areas or exclusion zones',
  FINAL_STEP: 'You\'re ready to get started. Create a project by uploading or drawing your project area. You can revisit this tour anytime using the help button.',
} as const;
