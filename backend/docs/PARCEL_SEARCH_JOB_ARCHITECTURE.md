# Parcel Search Job Architecture

Async parcel search: **filter once** in PostgreSQL, store **scalar pages in Redis**, stream **GeoJSON batches** over SSE.

## Flow

```mermaid
sequenceDiagram
  participant UI as ParcelFinderPanel
  participant API as FastAPI
  participant Redis as Redis_TTL_5m
  participant PG as PostgreSQL

  UI->>API: POST /parcel-search/jobs
  API->>Redis: meta + lookup dedup key
  API->>API: background filter task
  API-->>UI: job_id

  UI->>API: GET /parcel-search/jobs/{id}/stream SSE

  API->>PG: staged filter SQL once
  PG-->>API: objectid + scalars stream
  API->>Redis: page chunks JSON no geometry

  par Parallel geom workers max 6
    API->>Redis: read page ids
    API->>PG: geom WHERE objectid ANY
  end

  API-->>UI: SSE batch ordered 0..N
  API-->>UI: SSE complete
```

## Components

| Layer | File | Role |
|-------|------|------|
| SQL | `app/services/parcel_search_sql.py` | Staged pgAdmin-style filter; geom page fetch |
| Redis | `app/services/parcel_search_job_service.py` | Job meta, dedup lookup, scalar pages (TTL 300s) |
| Runner | `app/services/parcel_search_job_runner.py` | Filter job, ordered SSE streaming |
| API | `app/api/v1/endpoints/geoprocessing.py` | REST + SSE endpoints |
| Frontend | `frontend/src/lib/api.ts`, `ParcelFinderPanel.tsx` | Job create + SSE batch accumulation |

## Redis keys

```
parcel_search:lookup:{user_id}:{state}:{county}:{filters_hash}  → job_id
parcel_search:job:{job_id}:meta                                   → JSON
parcel_search:job:{job_id}:page:{n}                               → JSON array of scalars
```

Page element: `{ objectid, acres, owner_name, hosting_capacity_kw, dist_owner_name }` — **no geometry**.

## API

| Method | Path |
|--------|------|
| POST | `/api/v1/geoprocessing/parcel-search/jobs` |
| GET | `/api/v1/geoprocessing/parcel-search/jobs/{job_id}/status` |
| GET | `/api/v1/geoprocessing/parcel-search/jobs/{job_id}/stream` |
| DELETE | `/api/v1/geoprocessing/parcel-search/jobs/{job_id}` |

Legacy `POST /search-parcels-geojson` remains for external callers; the map UI uses jobs + SSE.

## SSE events

- `status` — filtering / streaming progress
- `filter_audit_step` — one funnel step as audit completes (`step`, partial `filter_summary`)
- `filter_audit_complete` — full `filter_summary` when incremental audit finishes
- `metadata` — `total_count`, optional partial `filter_summary`
- `batch` — `{ offset, features, batch_count }` (same shape as legacy pagination)
- `complete` — `{ total_count }`
- `error` — `{ message }`

Filter audit runs **in parallel** with the staged filter (one COUNT query per stage, pushed to Redis). SSE emits steps as they complete instead of blocking on a single monolithic audit query.

## Dev timing

When `APP_ENV` / `NODE_ENV` is not `production`, the backend logs one line per job:

`[DEV] parcel_search job=<id> timing_ms: wall=… filter=… audit=… audit_stages={…} geom_total=… geom_pages=N stream=…`

Covers filter SQL (EXISTS/LATERAL), incremental audit stages, geom page fetches, and total stream duration.

## Ops

- **Redis required** for jobs (503 if unavailable)
- Filter statement timeout: **300s** default (`PARCEL_SEARCH_FILTER_TIMEOUT_MS`)
- SSE wait timeout: **330s** default (`PARCEL_SEARCH_STREAM_WAIT_SEC`)
- Client cap: **5000** parcels (`MAX_TOTAL_RESULTS`)
- Page size: **500**
- Proxy: set `X-Accel-Buffering: no` for SSE

## Structure diagram

```mermaid
flowchart TB
  subgraph redis [Redis TTL 5min]
    lookup[lookup key]
    meta[job meta]
    pages[page 0..N scalars]
  end

  subgraph backend [Backend]
    P1[Phase1 FilterOnce SQL]
    P2[Phase2 Parallel geom pages]
    P3[Phase3 Ordered SSE]
  end

  UI[ParcelFinderPanel] --> P1
  P1 --> pages
  P1 --> meta
  lookup --> meta
  pages --> P2
  P2 --> P3
  P3 --> UI
```
