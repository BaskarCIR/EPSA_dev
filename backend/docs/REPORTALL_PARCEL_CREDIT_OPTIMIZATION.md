# ReportAll Parcel Credit Optimization

## Overview

This document describes the implementation for optimizing ReportAll USA parcel credit consumption in the EPSA application. The goal is to minimize API costs while still providing comprehensive parcel data when needed.

## ReportAll API Pricing Model

ReportAll USA charges for data access in two ways:

### 1. Tile Quota (Vector Tiles)
- **Base cost**: 1 tile quota per tile request
- **Free attributes**: `robust_id`, `county_id`, `county_name`, `state_abbr`, `muni_name`, `latitude`, `longitude`
- **Paid attributes**: Each additional field adds +1 tile quota per tile
  - `owner` (+1)
  - `parcel_id` (+1)

### 2. Parcel Credits (Standard API)
- **Cost**: 1 parcel credit per parcel returned from the API
- **Endpoints that consume credits**:
  - `/api/parcels` with `spatial_intersect` parameter
  - `/api/parcels` with `robust_id` parameter
  - Point queries return 1 parcel = 1 credit
  - Polygon queries return N parcels = N credits

## Implementation Strategy

### Cost Flow by User Action

| User Action | ReportAll Cost | Notes |
|-------------|----------------|-------|
| View map with parcels layer | Tile quota only | Uses vector tiles with `owner`, `parcel_id` |
| Click on parcel (popup) | **0 credits** | Shows tile data only (owner, parcel_id, county, state, municipality) |
| Add parcel to project | **1 credit** | Fetches full details + accurate geometry, stores in Firebase with `hasFullData: true` |
| Draw polygon AOI | **0 credits** | Polygon saved as boundary, no parcel lookup |
| Generate Report (pre-fetched parcels) | **0 credits** | Uses stored data when `hasFullData: true` |
| Generate Report (drawn polygons) | **1 credit per parcel** | Full details fetched via polygon query |

### Map Page (Zero Parcel Credits)

When a user clicks on a parcel on the map, the popup displays **only tile-available data**:
- APN/PIN (`parcel_id`)
- Owner (`owner`)
- Municipality (`muni_name`)
- County (`county_name`)
- State (`state_abbr`)

A call-to-action message encourages users to generate a report for full details.

**Files involved:**
- `EPSA-Web-Client/src/components/map/popup/ParcelPopup.tsx`
- `EPSA-Web-Client/src/components/map/hooks/useLayerManager.ts`
- `EPSA-Web-Client/src/components/map/ParcelFinderPanel.tsx`

### Report Generation (Parcel Credits Consumed)

When the user clicks "View Report", the backend fetches full parcel details:

#### For Manually Added Parcels (`source: "parcel"`)
1. Backend reads `robust_id` from stored feature properties
2. Calls `fetch_parcel_by_robust_id()` to get full details from ReportAll API
3. Returns complete parcel data (acreage, market value, flood zones, etc.)

#### For Drawn Polygons (User-drawn boundaries)
1. Backend converts polygon geometry to WKT format
2. Calls `fetch_parcels_in_polygon()` with the polygon WKT
3. ReportAll API returns all parcels intersecting the polygon (up to limit)
4. Each parcel returned consumes 1 parcel credit

**Files involved:**
- `EPSA-Backend/app/api/v1/endpoints/parcel_analysis.py`
- `EPSA-Backend/app/api/v1/endpoints/full_report_data.py`

## Configuration

### Environment Variables

```bash
# ReportAll API key
REPORTALL_CLIENT_KEY=your_api_key

# Maximum drawn polygons per project (default: 15)
REPORTALL_MAX_POLYGONS_PER_PROJECT=15

# Maximum parcels returned per polygon spatial query (default: 10)
REPORTALL_MAX_PARCELS_PER_POLYGON=10

# Enable/disable limits (default: true)
REPORTALL_ENABLE_LIMITS=true

# Enable fallback centroid search if polygon query fails (default: true)
REPORTALL_ENABLE_FALLBACK_SEARCH=true
```

### Config File Location
`EPSA-Backend/app/core/config.py`

## API Functions

### `fetch_parcel_by_robust_id(client_key, robust_id)`
Fetches full parcel details using the unique `robust_id`.

**Parameters:**
- `client_key`: ReportAll API client key
- `robust_id`: Unique parcel identifier from vector tiles

**Returns:** Dict with full parcel data or `None`

**Cost:** 1 parcel credit

### `fetch_parcels_in_polygon(client_key, polygon_wkt, max_results)`
Fetches all parcels within a polygon boundary.

**Parameters:**
- `client_key`: ReportAll API client key
- `polygon_wkt`: WKT representation of the polygon
- `max_results`: Maximum parcels to return (default: 10)

**Returns:** List of parcel data dicts

**Cost:** 1 parcel credit per parcel returned

### `fetch_parcel_at_location(client_key, lng, lat)`
Fetches the parcel at a specific coordinate (point query).

**Parameters:**
- `client_key`: ReportAll API client key
- `lng`: Longitude
- `lat`: Latitude

**Returns:** Dict with parcel data or `None`

**Cost:** 1 parcel credit

## Vector Tile Configuration

The parcel vector tiles are configured in:
`EPSA-Web-Client/src/components/map/config/layerConfig.ts`

```typescript
parcels: {
  id: 'parcels',
  source: {
    type: 'vector',
    tiles: [
      // Free fields: county_name, state_abbr, muni_name
      // Paid fields (+1 tile quota each): owner, parcel_id
      'https://epsa.app/backend/api/v1/geoprocessing/secure-reportall-tiles/{z}/{x}/{y}?outFields=owner,parcel_id,county_name,state_abbr,muni_name'
    ],
    minzoom: 13,
    maxzoom: 17,
    promoteId: {
      'parcels': 'robust_id'
    }
  }
}
```

## Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              MAP PAGE                                        │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  User clicks parcel ──► Show popup with tile data ──► Cost: 0 credits       │
│                         (NO highlight - tile geometry is inaccurate)         │
│                         Popup arrow indicates parcel location                │
│                                                                              │
│  User adds parcel ────► Fetch full data from API ───► Cost: 1 credit        │
│  to project             Store in Firebase with                               │
│                         hasFullData: true + ACCURATE geometry                │
│                                                                              │
│  User draws polygon ──► Save as AOI boundary ───────► Cost: 0 credits       │
│                         (polygon geometry)                                   │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                            REPORT GENERATION                                 │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  For each parcel ─────► Check hasFullData flag                               │
│  (source: "parcel")     ├─ true: Use stored data ───► Cost: 0 credits       │
│                         └─ false: Fetch from API ───► Cost: 1 credit        │
│                                                                              │
│  For each polygon ────► fetch_parcels_in_polygon() ─► Cost: N credits       │
│  (drawn boundary)       (all parcels within, max 10)   (N = parcels found)  │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

## Important Notes

### Vector Tile Geometry Limitations
Vector tile geometry is **zoom-level dependent** and not accurate for analysis:

**Why no parcel highlight on click:**
- Tile geometry varies by zoom level and is simplified for rendering
- Highlighting with tile geometry shows an INACCURATE boundary
- This can mislead users about the actual parcel shape
- Instead, popup shows with an arrow indicator pointing to the clicked location

**When user draws polygons:**
- The drawn polygon is saved directly as the AOI boundary
- Parcel detection within the boundary happens during report generation (backend)
- Do NOT try to extract parcel geometries from tiles for project boundaries

**Accurate geometry is obtained:**
- When "Add to Project" is clicked → Fetch from ReportAll API (1 credit)
- Geometry from API is precise and suitable for constraint map analysis

### Parcel Limit per Polygon
The `REPORTALL_MAX_PARCELS_PER_POLYGON` setting (default: 10) limits how many parcels are returned when a drawn polygon is analyzed. If a polygon contains more parcels than this limit, only the first N parcels are returned.

To increase this limit, set the environment variable:
```bash
REPORTALL_MAX_PARCELS_PER_POLYGON=50
```

### Feature Properties for Parcels

When storing a parcel in Firebase, include these properties:
```json
{
  "source": "parcel",
  "epsaFeatureType": "aoi",
  "robust_id": "AABChy7NXSVVpico",
  "parcel_id": "019-02646-002",
  "owner": "SMITH JOHN",
  "county_name": "Boone",
  "state_abbr": "AR",
  "muni_name": "Harrison",
  "hasFullData": true,
  "acreage_calc": 43.5,
  "mkt_val_tot": 150000,
  "fld_zone": "X"
}
```

Key properties:
- `source: "parcel"` - Identifies this as a manually added parcel
- `hasFullData: true` - Indicates full data was fetched from ReportAll API when added
  - If `true`: Backend uses stored data during report generation (no API call)
  - If `false`: Backend fetches from ReportAll API during report generation (1 credit)
- Full parcel attributes (acreage, market value, flood zones, etc.) are stored when `hasFullData: true`

## Changelog

- **2026-01-21**: Initial implementation
  - Removed API calls from map popup clicks
  - Added `fetch_parcel_by_robust_id()` for report generation
  - Added `fetch_parcels_in_polygon()` for drawn polygon analysis
  - Added `REPORTALL_MAX_PARCELS_PER_POLYGON` config setting
  - Updated tile configuration to include free attributes

- **2026-01-21**: Fetch full data when adding parcel (avoid duplicate API calls)
  - When user adds parcel to project, fetch full details from ReportAll API (1 credit)
  - Store complete data with accurate geometry and `hasFullData: true` flag
  - During report generation, check `hasFullData` flag - skip API call if data already exists
  - This ensures accurate geometry is stored and avoids wasting credits on duplicate fetches

- **2026-01-21**: Remove inaccurate tile geometry highlight on parcel click
  - Removed highlight when clicking on parcel (tile geometry is zoom-dependent and inaccurate)
  - Popup shows with arrow indicator pointing to the parcel location
  - Accurate geometry is only fetched and stored when "Add to Project" is clicked
  - This prevents inaccurate tile boundaries from being used in constraint map analysis
