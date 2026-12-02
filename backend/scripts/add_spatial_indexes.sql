-- ============================================================================
-- ADD SPATIAL INDEXES FOR BULK PARCEL ANALYSIS PERFORMANCE
-- ============================================================================
-- This script adds GIST spatial indexes to improve KNN (nearest neighbor)
-- queries for infrastructure distances and concerns calculations.
--
-- Without these indexes, queries can take 5+ seconds per parcel.
-- With indexes, queries complete in < 100ms per parcel.
-- ============================================================================

-- Infrastructure tables
-- ============================================================================

-- Substations
CREATE INDEX IF NOT EXISTS idx_us_substations_geom_gist 
ON public.us_substations USING GIST (geom);

-- Transmission lines
CREATE INDEX IF NOT EXISTS idx_transmission_lines_geom_gist 
ON public.transmission_lines USING GIST (geom);

-- Distribution lines (test table)
CREATE INDEX IF NOT EXISTS idx_us_distribution_lines_test_geometry_gist 
ON public.us_distribution_lines USING GIST (geometry);

-- If you have a production distribution_lines table, add this too:
-- CREATE INDEX IF NOT EXISTS idx_distribution_lines_geom_gist 
-- ON public.distribution_lines USING GIST (geom);


-- Concerns tables (within 2-mile radius checks)
-- ============================================================================

-- Critical habitat (TE species)
CREATE INDEX IF NOT EXISTS idx_critical_habitat_geom_gist 
ON public.critical_habitat USING GIST (geom);

-- Archaeological sites (NRHP)
CREATE INDEX IF NOT EXISTS idx_nrhp_geometry_gist 
ON public.nrhp USING GIST (geometry);

-- Conservation easements (NCED)
CREATE INDEX IF NOT EXISTS idx_nced_geometry_gist 
ON public.nced USING GIST (geometry);


-- Verify indexes were created
-- ============================================================================
SELECT 
    schemaname,
    tablename,
    indexname,
    indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname LIKE 'idx_%_gist'
ORDER BY tablename, indexname;

-- Show index sizes
-- ============================================================================
SELECT
    schemaname || '.' || tablename AS table_name,
    indexname,
    pg_size_pretty(pg_relation_size(indexrelid)) AS index_size
FROM pg_stat_user_indexes
WHERE schemaname = 'public'
  AND indexname LIKE 'idx_%_gist'
ORDER BY pg_relation_size(indexrelid) DESC;

