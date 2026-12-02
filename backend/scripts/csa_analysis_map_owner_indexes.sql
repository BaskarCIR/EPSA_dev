-- Run as the owner of public.csa_analysis (epsa_app often cannot).
CREATE INDEX IF NOT EXISTS csa_analysis_geom_gix
  ON public.csa_analysis USING GIST (geom);

CREATE INDEX IF NOT EXISTS csa_analysis_type_window_idx
  ON public.csa_analysis (type, time_window);

CREATE INDEX IF NOT EXISTS csa_analysis_state_county_idx
  ON public.csa_analysis (lower(state_name), lower(county_name));
