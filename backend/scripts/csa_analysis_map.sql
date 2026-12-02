-- County Sentiment Map Explorer: simplified geoms + GeoServer-ready view.
-- Safe to re-run. Does not drop public.csa (report table).
-- Indexes on public.csa_analysis itself require table owner; see
-- csa_analysis_map_owner_indexes.sql.

CREATE TABLE IF NOT EXISTS public.csa_analysis_geom_map (
  state_name text NOT NULL,
  county_name text NOT NULL,
  geom geometry(MultiPolygon, 4326) NOT NULL,
  PRIMARY KEY (state_name, county_name)
);

INSERT INTO public.csa_analysis_geom_map (state_name, county_name, geom)
SELECT DISTINCT ON (state_name, county_name)
  state_name,
  county_name,
  ST_Multi(
    ST_CollectionExtract(
      ST_MakeValid(ST_SimplifyPreserveTopology(geom, 0.005)),
      3
    )
  )::geometry(MultiPolygon, 4326)
FROM public.csa_analysis
WHERE geom IS NOT NULL
ORDER BY state_name, county_name
ON CONFLICT (state_name, county_name) DO NOTHING;

CREATE INDEX IF NOT EXISTS csa_analysis_geom_map_gix
  ON public.csa_analysis_geom_map USING GIST (geom);

CREATE OR REPLACE VIEW public.csa_analysis_map AS
SELECT
  a.state_name,
  a.county_name,
  a.type,
  a.time_window,
  a.sentiment,
  a.overall_sentiment,
  left(coalesce(a.notice, ''), 500) AS notice,
  a.collected_at,
  COALESCE(g.geom, a.geom) AS geom
FROM public.csa_analysis a
LEFT JOIN public.csa_analysis_geom_map g
  ON g.state_name = a.state_name
 AND g.county_name = a.county_name;

COMMENT ON VIEW public.csa_analysis_map IS
  'GeoServer layer epsa:csa_analysis_map. Filter with CQL_FILTER type=''Solar'' AND time_window=''3 months''.';
