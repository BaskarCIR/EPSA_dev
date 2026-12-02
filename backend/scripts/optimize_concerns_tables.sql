-- ============================================================================
-- OPTIMIZE CONCERNS TABLES FOR FAST DISTANCE QUERIES
-- ============================================================================
-- This script optimizes critical_habitat, nrhp, and nced tables
-- for fast geography-based distance queries.
--
-- Problem: ST_DWithin with geography type is slow on large tables
-- Solution: Add GIST indexes on geography-casted columns
-- ============================================================================

-- Check table sizes first
-- ============================================================================
SELECT 
    schemaname,
    tablename,
    pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename)) AS total_size,
    pg_size_pretty(pg_relation_size(schemaname||'.'||tablename)) AS table_size,
    pg_size_pretty(pg_total_relation_size(schemaname||'.'||tablename) - pg_relation_size(schemaname||'.'||tablename)) AS indexes_size
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('critical_habitat', 'nrhp', 'nced')
ORDER BY pg_total_relation_size(schemaname||'.'||tablename) DESC;


-- Option 1: Add GIST indexes on geometry columns (RECOMMENDED)
-- ============================================================================
-- These indexes will help with ST_DWithin pre-filtering

-- Critical Habitat (TE Species)
CREATE INDEX IF NOT EXISTS idx_critical_habitat_geom_gist 
ON public.critical_habitat USING GIST (geom);

-- NRHP (Archaeological)  
CREATE INDEX IF NOT EXISTS idx_nrhp_geometry_gist 
ON public.nrhp USING GIST (geometry);

-- NCED (Conservation)
CREATE INDEX IF NOT EXISTS idx_nced_geometry_gist 
ON public.nced USING GIST (geometry);


-- Option 2: Add GIST indexes on geography-casted columns (EVEN FASTER)
-- ============================================================================
-- These are expression indexes that store pre-casted geography values
-- WARNING: These can be large and take time to build on big tables

-- Critical Habitat - geography index
CREATE INDEX IF NOT EXISTS idx_critical_habitat_geog_gist 
ON public.critical_habitat USING GIST (CAST(geom AS geography));

-- NRHP - geography index
CREATE INDEX IF NOT EXISTS idx_nrhp_geog_gist 
ON public.nrhp USING GIST (CAST(geometry AS geography));

-- NCED - geography index  
CREATE INDEX IF NOT EXISTS idx_nced_geog_gist 
ON public.nced USING GIST (CAST(geometry AS geography));


-- Analyze tables to update statistics
-- ============================================================================
ANALYZE public.critical_habitat;
ANALYZE public.nrhp;
ANALYZE public.nced;


-- Verify indexes were created
-- ============================================================================
SELECT 
    schemaname,
    tablename,
    indexname,
    pg_size_pretty(pg_relation_size(indexrelid)) AS index_size
FROM pg_indexes
JOIN pg_class ON indexname = relname
WHERE schemaname = 'public'
  AND tablename IN ('critical_habitat', 'nrhp', 'nced')
ORDER BY tablename, indexname;


-- Test query performance (replace coordinates with your test parcel)
-- ============================================================================
EXPLAIN ANALYZE
WITH parcel_centroid AS (
    SELECT ST_SetSRID(ST_MakePoint(-76.844508388, 38.802494196), 4326) AS geom
)
SELECT 
    ST_Distance(pc.geom::geography, ch.geom::geography) as distance_m
FROM parcel_centroid pc
CROSS JOIN public.critical_habitat ch
WHERE ch.geom IS NOT NULL
  AND ST_DWithin(pc.geom::geography, ch.geom::geography, 3218.688)
ORDER BY pc.geom::geography <-> ch.geom::geography
LIMIT 1;


-- ============================================================================
-- ALTERNATIVE: If tables are HUGE (100M+ rows), consider pre-filtering
-- ============================================================================
-- Create materialized views with only relevant data (US mainland + buffer)

-- Example for critical habitat (adjust bbox for your area of interest)
/*
CREATE MATERIALIZED VIEW critical_habitat_us AS
SELECT *
FROM public.critical_habitat
WHERE geom && ST_MakeEnvelope(-130, 24, -65, 50, 4326)  -- Continental US + buffer
  AND geom IS NOT NULL;

CREATE INDEX idx_critical_habitat_us_geom_gist 
ON critical_habitat_us USING GIST (geom);

CREATE INDEX idx_critical_habitat_us_geog_gist 
ON critical_habitat_us USING GIST (CAST(geom AS geography));

-- Then update queries to use critical_habitat_us instead of critical_habitat
*/


-- ============================================================================
-- TROUBLESHOOTING
-- ============================================================================

-- Check if indexes are being used
-- Run EXPLAIN ANALYZE on the query above and look for:
-- - "Index Scan" or "Bitmap Index Scan" = GOOD (index is used)
-- - "Seq Scan" = BAD (full table scan, index not used)

-- If indexes aren't being used, check:
-- 1. Table statistics are up to date (run ANALYZE)
-- 2. Indexes exist and are valid
-- 3. Query uses same cast as index (e.g., both use ::geography)

-- Check index usage stats
SELECT 
    schemaname,
    tablename,
    indexname,
    idx_scan as index_scans,
    idx_tup_read as tuples_read,
    idx_tup_fetch as tuples_fetched
FROM pg_stat_user_indexes
WHERE schemaname = 'public'
  AND tablename IN ('critical_habitat', 'nrhp', 'nced')
ORDER BY tablename, indexname;

