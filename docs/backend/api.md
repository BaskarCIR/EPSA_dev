# Backend API Reference

EPSA backend exposes FastAPI endpoints for authentication, project workflows,
analysis operations, reporting, and supporting services.

---

## OpenAPI Documentation

When backend is running locally:

- Swagger UI: `http://localhost:8000/api/docs`
- ReDoc: `http://localhost:8000/api/redoc`

These are the source of truth for:
- endpoint paths
- request/response schemas
- auth requirements
- error models

---

## API Runtime in Local Dev

- Backend API: local (`uvicorn app.main:app --reload --port 8000`)
- Redis-backed async jobs: local workers
- Database + GeoServer dependencies: production-managed endpoints via env

---

## Typical Backend Domains

While exact routes evolve, APIs generally cover:

- Authentication and user/session operations
- Project creation and management
- Site/analysis workflows
- Report generation and export orchestration
- Billing/subscription related operations
- Health/status endpoints

Use Swagger UI for the exact current route list.

---

## Testing API Changes

For backend API development:

1. Run API + both workers + Redis
2. Validate endpoint behavior in Swagger
3. Verify frontend flow compatibility
4. Confirm no regression in async report/export pipeline
