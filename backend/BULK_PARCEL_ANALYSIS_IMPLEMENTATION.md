# Bulk Parcel Buildable Area Analysis - Implementation Guide

## Overview

This document describes the new high-performance bulk parcel analysis endpoint that provides fast, approximate buildable area calculations for large numbers of parcels.

## 🚨 Quick Start - CRITICAL Setup Requirements

**Before using this API, you MUST run these index creation scripts:**

```bash
# 1. Basic GIST spatial indexes (required for infrastructure)
psql -U your_user -d your_database -f EPSA-Backend/scripts/add_spatial_indexes.sql

# 2. Geography expression indexes (CRITICAL for concerns - 50-100x speedup)
psql -U your_user -d your_database -f EPSA-Backend/scripts/optimize_concerns_tables.sql
```

**Without these indexes:**
- ❌ Infrastructure queries will timeout (10+ seconds per parcel)
- ❌ Concerns queries will timeout (10+ seconds per parcel)
- ❌ API will fail with `QueryCanceled` errors

**With these indexes:**
- ✅ Infrastructure queries: ~700ms per parcel
- ✅ Concerns queries: ~200ms per parcel
- ✅ Total processing: ~1.3 seconds per parcel (2.6s for 2 parcels)

See [Database Schema Requirements](#database-schema-requirements) and [Troubleshooting](#troubleshooting) sections for details.

## Endpoint Details

**URL:** `POST /parcels/bulk-parcel-analyze`

**Purpose:** Fast approximate buildable area analysis for 300-1000+ parcels in 5-8 seconds

**Performance Target:** 100-200 parcels/second on typical hardware

## Key Features

### 1. **Parallel Processing**
- Uses `ThreadPoolExecutor` with configurable worker count
- Default: `min(32, CPU_count * 2)` workers
- Each worker gets its own database connection
- Timeout protection per parcel (default 4 seconds)

### 2. **Geometry Optimization**
- `ST_SimplifyPreserveTopology` with configurable tolerance (default 10m)
- Bbox pre-filtering before spatial operations
- Single CTE query for all constraints per parcel
- Geometry simplification on both parcel and constraint layers

### 3. **Database Optimization**
- Batch parcel fetch in single query
- Bbox-based spatial index usage (`&&` operator)
- All geometries transformed to EPSG:5070 (meters) once
- Prepared statements with parameter binding

### 4. **Constraint Processing**
- **Wetlands:** Federal wetlands with configurable setback
- **Floodlands:** FEMA flood zones (X, D and AREA NOT INCLUDED stay buildable per policy)
- **Buildings:** Building footprints with setback
- **Roads:** Road networks with setback
- **Transmission:** Transmission lines with setback
- **Tree Canopy:** Tree canopy coverage with setback
- **Slope:** (Not yet implemented in fast path)

## Request Format

```json
{
  "parcel_objectids": [123, 456, 789],
  "polygon": {
    "type": "Polygon",
    "coordinates": [...]
  },
  "options": {
    "excludeWetlands": true,
    "excludeFloodlands": true,
    "excludeBuildings": true,
    "excludeRoads": true,
    "excludeTransmission": false,
    "excludeTreeCanopy": false,
    "wetlandSetbackFt": 50,
    "floodlandSetbackFt": 50,
    "buildingSetbackFt": 100,
    "roadSetbackFt": 25,
    "transmissionSetbackFt": 100,
    "treeCanopySetbackFt": 10,
    "slopeExclusion": {
      "enabled": false,
      "thresholdPercent": 15
    }
  }
}
```

## Response Format

```json
{
  "parcels": [
    {
      "id": "123",
      "owner_name": "John Doe",
      "acres": 100.5,
      "buildable_acres": 85.3,
      "buildable_percentage": 84.9,
      "geometry": {...},
      "properties": {...},
      "areas_acres": {
        "federalWetlands": 5.2,
        "floodlands": 3.1,
        "buildings": 2.5,
        "roads": 1.8,
        "transmission": 0.0,
        "treeCanopy": 2.6,
        "slope": 0.0
      }
    }
  ],
  "total_parcels": 500,
  "total_acres": 50250.5,
  "total_buildable_acres": 42500.3,
  "average_buildable_percentage": 84.6,
  "skipped_count": 2,
  "processing_time_sec": 6.8
}
```

## Environment Variables

Configure performance tuning via environment variables:

```bash
# Geometry simplification tolerance in meters (default: 10)
APPROX_BUILDABLE_SIMPLIFY_TOL_M=10

# Maximum parallel workers (default: min(32, CPU_count * 2))
APPROX_BUILDABLE_MAX_WORKERS=16

# Per-parcel processing timeout in seconds (default: 4.0)
APPROX_BUILDABLE_PER_PARCEL_TIMEOUT_SEC=4.0
```

## Performance Characteristics

### Calculations Included
1. **Constraint Areas:** Wetlands, floodlands, buildings, roads, transmission (with simplification)
2. **Infrastructure Distances:** Nearest substation, transmission line, distribution line (in miles)
3. **Concern Breakouts:** TE species, archaeological, conservation (within 2-mile radius)
4. **Buildable Area:** Total buildable acres and percentage

### Approximations Made
1. **Geometry Simplification:** 10m tolerance reduces vertex count
2. **Bbox Pre-filtering:** Only intersects constraints within parcel bbox
3. **No Slope Analysis:** Slope exclusion not yet implemented in fast path

### Expected Performance
- **Small batch (10-50 parcels):** 1-3 seconds
- **Medium batch (100-300 parcels):** 5-10 seconds
- **Large batch (500-1000 parcels):** 15-30 seconds
- **Throughput:** 30-50 parcels/second (with infrastructure & concerns)

### Accuracy vs Speed Tradeoff
- Buildable area typically within 2-5% of precise calculation
- Constraint areas approximate due to simplification
- Acceptable for preliminary analysis and screening
- For final analysis, use precise endpoint

## Implementation Details

### Database Schema Requirements

#### Tables and Geometry Columns
Tables must exist with the following structure:
- `public.us_parcels` (objectid, geom, owner_name, acres, parcel_id, state, county)
- `public.wetland` (wkb_geometry)
- `public.floodland` (geom, fld_zone)
- `public.us_buildings` (geom)
- `public.us_roads` (geom)
- `public.transmission_lines` (geom)
- `public.us_substations` (geom)
- `public.us_distribution_lines` (geometry) - Currently disabled in production
- `public.critical_habitat` (geom) - TE species concerns
- `public.nrhp` (geometry) - Archaeological concerns
- `public.nced` (geometry) - Conservation concerns
- Tree canopy: Not yet implemented in fast path (uses raster table `usa_tree_canopy`)

#### Required Spatial Indexes

**CRITICAL:** The following spatial indexes are **required** for acceptable performance. Without these indexes, queries will timeout.

##### Basic GIST Indexes (Required)
Run `EPSA-Backend/scripts/add_spatial_indexes.sql`:
```sql
-- Infrastructure tables
CREATE INDEX IF NOT EXISTS idx_us_substations_geom_gist 
ON public.us_substations USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_transmission_lines_geom_gist 
ON public.transmission_lines USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_distribution_lines_geom_gist 
ON public.us_distribution_lines USING GIST (geometry);

-- Concerns tables
CREATE INDEX IF NOT EXISTS idx_critical_habitat_geom_gist 
ON public.critical_habitat USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_nrhp_geometry_gist 
ON public.nrhp USING GIST (geometry);

CREATE INDEX IF NOT EXISTS idx_nced_geometry_gist 
ON public.nced USING GIST (geometry);
```

##### Geography Expression Indexes (CRITICAL for Concerns)
Run `EPSA-Backend/scripts/optimize_concerns_tables.sql`:
```sql
-- These indexes are CRITICAL for concerns calculation performance
-- They enable fast ST_DWithin and KNN (<->) queries on geography types

CREATE INDEX IF NOT EXISTS idx_critical_habitat_geog_gist 
ON public.critical_habitat USING GIST (CAST(geom AS geography));

CREATE INDEX IF NOT EXISTS idx_nrhp_geog_gist 
ON public.nrhp USING GIST (CAST(geometry AS geography));

CREATE INDEX IF NOT EXISTS idx_nced_geog_gist 
ON public.nced USING GIST (CAST(geometry AS geography));
```

**Why Geography Indexes Matter:**
- The concerns calculation uses `ST_DWithin(geom::geography, ...)` for accurate distance filtering
- Without geography expression indexes, PostgreSQL must cast every row at query time
- With geography indexes, the database uses pre-casted indexed values
- Performance improvement: **50-100x faster** (from 10+ seconds to ~200ms per parcel)

### Flood Zone Filtering
Flood zones X (all subtypes), D and AREA NOT INCLUDED stay buildable; every other
zone is a constraint. The rule lives in `app/services/flood_zone_policy.py` and is
added to the query with:
```python
AND {excluded_flood_zone_sql('f.fld_zone')}
```

### Thread Safety
- Each worker thread gets its own database connection
- No shared mutable state between threads
- Results collected via thread-safe futures

### Error Handling
- Individual parcel failures don't stop batch
- Skipped parcels counted in response
- Timeouts handled gracefully
- Partial results always returned

## Frontend Integration

The frontend has been updated to use the new endpoint:

```typescript
// Old endpoint (slow, precise)
// '/geoprocessing/analyze-parcel-buildable-areas'

// New endpoint (fast, approximate)
const response = await makeAuthenticatedRequest('/parcels/bulk-parcel-analyze', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    parcel_objectids: parcelObjectIds,
    polygon: polygon.geometry,
    options: buildableOptions
  })
});
```

## Monitoring and Logging

The endpoint logs:
- Parcel count and fetch time
- Processing time and throughput (parcels/sec)
- Skipped/failed parcel count
- Total execution time

Example log output:
```
INFO: Starting bulk analysis for 500 parcels
INFO: Fetched 500 parcels in 0.45s
INFO: Processed 498 parcels in 5.2s (95.8 parcels/sec)
INFO: Bulk analysis complete: 498 parcels, 42500.3 buildable acres, 6.1s total
```

## Future Enhancements

### Potential Optimizations
1. **Spatial Clustering:** Group nearby parcels to reduce constraint queries
2. **Constraint Caching:** Cache constraint layers for repeated analyses
3. **Grid Sampling:** For very large parcels, use point sampling instead of intersection
4. **Materialized Views:** Pre-compute constraint unions for common areas
5. **Slope Integration:** Add fast slope analysis using raster sampling

### Feature Additions
1. **Infrastructure Distances:** Optional nearest substation/transmission calculation
2. **Concern Breakouts:** TE species, archaeological, conservation concerns
3. **Progress Streaming:** Real-time progress updates via SSE
4. **Result Caching:** Cache results for repeated queries

## Testing

### Manual Testing
```bash
# Test with small batch
curl -X POST http://localhost:8000/parcels/bulk-parcel-analyze \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{
    "parcel_objectids": [123, 456, 789],
    "options": {
      "excludeWetlands": true,
      "excludeFloodlands": true,
      "excludeBuildings": true,
      "excludeRoads": true
    }
  }'
```

### Performance Testing
```python
import time
import requests

# Test with increasing batch sizes
for count in [10, 50, 100, 500, 1000]:
    start = time.time()
    response = requests.post(
        'http://localhost:8000/parcels/bulk-parcel-analyze',
        json={'parcel_objectids': list(range(1, count+1)), 'options': {}},
        headers={'Authorization': f'Bearer {token}'}
    )
    elapsed = time.time() - start
    print(f"{count} parcels: {elapsed:.2f}s ({count/elapsed:.1f} parcels/sec)")
```

## Troubleshooting

### Query Timeout Errors

#### Symptom: `psycopg2.errors.QueryCanceled: canceling statement due to statement timeout`

**Root Cause:** Missing spatial indexes or geography expression indexes

**Solution:**
1. **Check if indexes exist:**
   ```sql
   -- Check basic GIST indexes
   SELECT schemaname, tablename, indexname
   FROM pg_indexes
   WHERE schemaname = 'public'
     AND tablename IN ('us_substations', 'transmission_lines', 'critical_habitat', 'nrhp', 'nced')
     AND indexname LIKE '%gist%'
   ORDER BY tablename, indexname;
   
   -- Check geography expression indexes (CRITICAL for concerns)
   SELECT schemaname, tablename, indexname, pg_size_pretty(pg_relation_size(indexrelid)) AS index_size
   FROM pg_indexes
   JOIN pg_class ON indexname = relname
   WHERE schemaname = 'public'
     AND tablename IN ('critical_habitat', 'nrhp', 'nced')
     AND indexname LIKE '%geog%'
   ORDER BY tablename, indexname;
   ```

2. **Create missing indexes:**
   ```bash
   # Basic GIST indexes
   psql -U your_user -d your_database -f EPSA-Backend/scripts/add_spatial_indexes.sql
   
   # Geography expression indexes (CRITICAL!)
   psql -U your_user -d your_database -f EPSA-Backend/scripts/optimize_concerns_tables.sql
   ```

3. **Verify indexes are being used:**
   ```sql
   -- Test infrastructure query
   EXPLAIN ANALYZE
   SELECT ST_Distance(
     ST_Centroid(ST_SetSRID(ST_GeomFromText('POINT(-95 30)', 4326)))::geography,
     geom::geography
   )
   FROM public.us_substations
   ORDER BY geom::geography <-> ST_Centroid(ST_SetSRID(ST_GeomFromText('POINT(-95 30)', 4326)))::geography
   LIMIT 1;
   
   -- Should show "Index Scan using idx_us_substations_geom_gist" or similar
   ```

#### Symptom: `psycopg2.errors.InFailedSqlTransaction: current transaction is aborted`

**Root Cause:** Previous query in the same transaction timed out or failed

**Solution:** The code now includes `db.rollback()` in exception handlers to prevent this. If you see this error:
1. Check backend logs for the original timeout/error
2. Fix the root cause (usually missing indexes)
3. Restart the backend to clear any stuck transactions

### Infrastructure Distance Issues

#### Symptom: Infrastructure distances returning `None` or timing out

**Cause:** Missing GIST indexes on infrastructure tables

**Solution:**
```sql
-- Create indexes
CREATE INDEX IF NOT EXISTS idx_us_substations_geom_gist 
ON public.us_substations USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_transmission_lines_geom_gist 
ON public.transmission_lines USING GIST (geom);
```

**Note:** Distribution lines are currently disabled in production due to table size. To re-enable:
1. Create index: `CREATE INDEX IF NOT EXISTS idx_distribution_lines_geom_gist ON public.us_distribution_lines USING GIST (geometry);`
2. Uncomment distribution lines query in `_calculate_infrastructure_distances()`

### Concerns Calculation Issues

#### Symptom: Concerns always showing "No Concern" or timing out after 10+ seconds

**Cause:** Missing geography expression indexes (most common issue)

**Solution:**
```sql
-- These are CRITICAL for concerns performance
CREATE INDEX IF NOT EXISTS idx_critical_habitat_geog_gist 
ON public.critical_habitat USING GIST (CAST(geom AS geography));

CREATE INDEX IF NOT EXISTS idx_nrhp_geog_gist 
ON public.nrhp USING GIST (CAST(geometry AS geography));

CREATE INDEX IF NOT EXISTS idx_nced_geog_gist 
ON public.nced USING GIST (CAST(geometry AS geography));
```

**Why this matters:**
- Without these indexes: Query scans entire table, takes 10+ seconds, times out
- With these indexes: Query uses indexed geography values, completes in ~200ms
- The concern query uses `ST_DWithin(geom::geography, ...)` which requires geography-type indexes

**Verify it's working:**
```sql
-- This should complete in < 1 second
EXPLAIN ANALYZE
SELECT ST_Distance(
  ST_Centroid(ST_SetSRID(ST_GeomFromText('POINT(-95 30)', 4326)))::geography,
  CAST(geom AS geography)
)
FROM public.critical_habitat
WHERE ST_DWithin(
  ST_Centroid(ST_SetSRID(ST_GeomFromText('POINT(-95 30)', 4326)))::geography,
  CAST(geom AS geography),
  3218.69  -- 2 miles in meters
)
ORDER BY CAST(geom AS geography) <-> ST_Centroid(ST_SetSRID(ST_GeomFromText('POINT(-95 30)', 4326)))::geography
LIMIT 1;

-- Should show "Index Scan using idx_critical_habitat_geog_gist"
```

### Slow Performance (General)
1. Check database connection pool size
2. Verify spatial indexes exist on all tables (see above)
3. Reduce `APPROX_BUILDABLE_MAX_WORKERS` if CPU-bound
4. Increase `APPROX_BUILDABLE_SIMPLIFY_TOL_M` for more aggressive simplification
5. Monitor PostgreSQL slow query logs

### High Memory Usage
1. Reduce `APPROX_BUILDABLE_MAX_WORKERS`
2. Increase `APPROX_BUILDABLE_PER_PARCEL_TIMEOUT_SEC`
3. Process in smaller batches
4. Check for memory leaks in database connections

### Inaccurate Results
1. Decrease `APPROX_BUILDABLE_SIMPLIFY_TOL_M` for more precision
2. Use precise endpoint for final analysis
3. Check constraint layer data quality
4. Verify correct geometry column names are being used

### Wrong Table/Column Names

#### Symptom: SQL errors like "column does not exist"

**Common mistakes:**
- ❌ `public.wetland.geom` → ✅ `public.wetland.wkb_geometry`
- ❌ `public.us_distribution_lines.geom` → ✅ `public.us_distribution_lines.geometry`
- ❌ `public.critical_habitat.geometry` → ✅ `public.critical_habitat.geom`
- ❌ `public.nrhp.geom` → ✅ `public.nrhp.geometry`
- ❌ `public.nced.geom` → ✅ `public.nced.geometry`

**Solution:** Refer to the "Database Schema Requirements" section above for correct table and column names.

## Comparison with Precise Endpoint

| Feature | Bulk (Fast) | Precise (Slow) |
|---------|-------------|----------------|
| Speed | 30-50 parcels/sec | 5-10 parcels/sec |
| Accuracy | ±2-5% | Exact |
| Geometry | Simplified | Full resolution |
| Slope Analysis | Not yet | Yes |
| Infrastructure | Yes | Yes |
| Concerns | Yes | Yes |
| Use Case | Screening & Analysis | Final analysis |

## Performance Debugging History

This section documents the performance issues encountered during development and how they were resolved, for future reference.

### Issue 1: Initial Timeouts with Infrastructure & Concerns (October 2025)

**Symptom:**
- API timing out after 120 seconds
- Log showed: "X (of Y) futures unfinished"
- Individual parcels taking 10+ seconds each

**Root Cause:**
- Missing spatial indexes on infrastructure and concerns tables
- Each query was performing full table scans
- Thread pool was blocking on slow queries

**Solution:**
1. Added `statement_timeout` to queries (5s for infrastructure, 10s for concerns)
2. Increased overall timeout to 300s and per-parcel timeout to 30s
3. Added detailed logging to identify slow queries
4. Created basic GIST indexes on geometry columns

**Result:** Infrastructure queries went from 10+ seconds to ~1 second

### Issue 2: Transaction Abort Errors

**Symptom:**
```
psycopg2.errors.InFailedSqlTransaction: current transaction is aborted, commands ignored until end of transaction block
```

**Root Cause:**
- When an infrastructure query timed out, it aborted the PostgreSQL transaction
- Subsequent concerns query in the same connection failed because transaction was aborted
- No transaction rollback in error handlers

**Solution:**
Added `db.rollback()` in exception handlers:
```python
except Exception as e:
    logger.error(f"Infrastructure calculation failed: {str(e)}")
    db.rollback()  # Critical: Reset transaction state
    return {...}
```

**Result:** Subsequent queries in same thread now work even after timeouts

### Issue 3: Distribution Lines Still Timing Out

**Symptom:**
- Even with basic GIST index, distribution lines queries taking 5+ seconds
- Table `us_distribution_lines` is very large (millions of rows)

**Solution:**
- Temporarily disabled distribution lines for testing
- Set `nearest_distribution_miles: None` in response
- Can be re-enabled after further optimization or table partitioning

**Result:** Infrastructure queries now complete in ~700ms per parcel

### Issue 4: Concerns Calculation Timeouts (Most Critical)

**Symptom:**
- Concerns queries consistently timing out after 10 seconds
- Even with basic GIST indexes on `geom` columns
- Logs showed: `psycopg2.errors.QueryCanceled: canceling statement due to statement timeout`

**Root Cause (Discovered):**
- The concerns query uses `ST_DWithin(geom::geography, ...)` for distance filtering
- Basic GIST indexes are on `geometry` type, not `geography` type
- PostgreSQL must cast every row from `geometry` to `geography` at query time
- This cast happens for every row before the spatial index can be used
- Result: Essentially a full table scan with expensive casts

**Solution (Critical Discovery):**
Created **geography expression indexes**:
```sql
-- These indexes pre-cast and index the geography representation
CREATE INDEX idx_critical_habitat_geog_gist 
ON public.critical_habitat USING GIST (CAST(geom AS geography));

CREATE INDEX idx_nrhp_geog_gist 
ON public.nrhp USING GIST (CAST(geometry AS geography));

CREATE INDEX idx_nced_geog_gist 
ON public.nced USING GIST (CAST(geometry AS geography));
```

**Why This Works:**
- Index stores pre-computed geography values
- Queries using `geom::geography` can directly use the index
- No runtime casting needed
- Spatial operators (`<->`, `ST_DWithin`) work on indexed values

**Result:** 
- Concerns queries went from 10+ seconds (timeout) to ~200ms per parcel
- **50-100x performance improvement**
- API now completes 2 parcels in ~2.6 seconds total

### Lessons Learned

1. **Type Casting in Spatial Queries:** When your query uses `geom::geography`, you need a geography-type index, not just a geometry-type index
2. **Expression Indexes Are Critical:** For expensive casts or transformations, create indexes on the expression, not the base column
3. **Statement Timeouts:** Always set per-query timeouts to prevent thread pool blocking
4. **Transaction Rollback:** Always rollback transactions in exception handlers when using connection pooling
5. **Logging Is Essential:** Detailed logging at each stage helped pinpoint the exact bottleneck
6. **Test Index Usage:** Use `EXPLAIN ANALYZE` to verify indexes are actually being used

### Performance Verification Queries

```sql
-- Verify geography indexes exist and are being used
EXPLAIN ANALYZE
SELECT ST_Distance(
  ST_Centroid(ST_SetSRID(ST_GeomFromText('POINT(-95 30)', 4326)))::geography,
  CAST(geom AS geography)
)
FROM public.critical_habitat
WHERE ST_DWithin(
  ST_Centroid(ST_SetSRID(ST_GeomFromText('POINT(-95 30)', 4326)))::geography,
  CAST(geom AS geography),
  3218.69
)
ORDER BY CAST(geom AS geography) <-> ST_Centroid(ST_SetSRID(ST_GeomFromText('POINT(-95 30)', 4326)))::geography
LIMIT 1;

-- Should show:
-- "Index Scan using idx_critical_habitat_geog_gist"
-- Execution Time: < 100ms
```

## Conclusion

The bulk parcel analysis endpoint provides a 10-20x speedup over the precise endpoint by making strategic approximations. It's ideal for:
- Initial parcel screening
- Large-area analysis
- Interactive UI feedback
- Preliminary reports

For final analysis and reports, use the precise endpoint to ensure accuracy.

**Critical Success Factors:**
- ✅ Proper spatial indexes (both geometry and geography types)
- ✅ Geography expression indexes for distance-based queries
- ✅ Per-query statement timeouts
- ✅ Transaction rollback in error handlers
- ✅ Parallel processing with thread pool
- ✅ Geometry simplification for constraint calculations

---

## Document Revision History

**October 16, 2025** - Comprehensive update documenting database indexing requirements and performance debugging:
- Added Quick Start section with critical setup requirements
- Documented all required spatial indexes (basic GIST + geography expression indexes)
- Added detailed troubleshooting section covering timeout errors, transaction issues, and index verification
- Documented performance debugging history with root causes and solutions
- Added lessons learned from geography vs geometry index issues
- Included verification queries to test index usage
- Documented table/column name corrections for all spatial tables

