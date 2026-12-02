# System Overview

EPSA is a monorepo with three primary applications:

```text
epsa/
|- backend/    FastAPI API + async workers (analysis/report pipeline)
|- frontend/   React + Vite product app (map, workflow, reports)
`- landing/    Marketing website
```

The product architecture is API-first:
- `frontend` drives user actions and map workflows
- `backend` coordinates analysis, external services, and report generation
- Redis powers asynchronous job execution through dedicated workers

---

## High-Level Request Flow

1. User opens the map workflow in frontend and selects a site/project context.
2. Frontend sends analysis/report requests to backend APIs.
3. Backend validates input, reads required project data, and fans out work to:
   - external data providers
   - internal analysis services
   - async queues (for long-running report/export jobs)
4. Workers process queued jobs (report generation + export generation).
5. Backend stores/serves job state and output metadata.
6. Frontend polls or refreshes status and shows final outputs to user.

---

## Runtime Topology (Current)

### Local Development

- Frontend runs locally (`npm run dev`)
- Backend API runs locally (`uvicorn app.main:app --reload --port 8000`)
- Workers run locally in separate terminals:
  - `python -m app.workers.report_generator`
  - `python -m app.workers.export_worker`
- Redis runs locally through Docker (`docker-compose up -d redis`)

### Managed/Remote Services

- Primary database is production-managed
- GeoServer/layer hosting is production-managed
- Firebase and other third-party services are remote-managed

---

## Core Components

| Component | Responsibility |
|---|---|
| Frontend (`frontend`) | User flows, map interactions, API orchestration from browser |
| Backend API (`backend`) | Business logic, integrations, auth-protected service layer |
| Report Worker | Long-running report assembly and related pipeline tasks |
| Export Worker | Export-oriented async jobs (e.g., generated output artifacts) |
| Redis | Queue/message backbone for async workloads |

---

## Local Default Ports

| Service | Port |
|---|---|
| Backend API | `8000` |
| Frontend Dev Server | `5173` |
| Redis | `6379` |

Landing is typically a static workflow; use `landing/readme.md` when actively editing landing assets.