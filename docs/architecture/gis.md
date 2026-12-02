# GIS and Spatial Architecture

EPSA uses a hybrid spatial model:
- interactive geospatial UX in frontend
- managed spatial/layer infrastructure on backend side
- derived analysis included in project/report workflows

---

## Spatial Runtime Model

```text
Frontend (Mapbox GL JS)
  -> Calls backend APIs for analysis/results
  -> Reads configured GeoServer/map layer endpoints

Backend Services
  -> Orchestrate spatial checks and data enrichment
  -> Combine external + internal GIS context for outputs

Managed Spatial Infrastructure
  -> Production-managed database + GeoServer layers
```

In local development, Redis is local, while DB/GeoServer are production-managed.

---

## Spatial Responsibilities by Layer

### Frontend (Map UX)

- Render project context and analysis overlays
- Capture user map-driven inputs for site workflows
- Display resulting constraints and report-linked map context

### Backend (Spatial Orchestration)

- Run server-side spatial/business checks
- Merge third-party GIS inputs with managed internal layers
- Return normalized, product-ready results to frontend/workers

### Managed GeoServer/Data Layer

- Hosts and serves operational map/layer datasets
- Provides consistent layer endpoints for EPSA workflows
- Enables standardized GIS outputs across projects

---

## Typical Constraint Categories

EPSA workflows commonly evaluate:

- Flood and water-related constraints
- Environmental/ecological sensitivity layers
- Infrastructure/grid-access context
- Jurisdiction/regulatory map context

Exact datasets may evolve by market, data licensing, and product scope.

---

## Environment Notes

- Frontend points to configured map/layer URLs through env values (for example `VITE_GEOSERVER_URL`).
- Backend uses service-level GIS configuration from backend env.
- Keep local docs aligned with managed-production ownership (no local GeoServer setup requirement in standard workflow).