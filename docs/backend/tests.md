# Backend tests

Automated tests for the EPSA FastAPI backend live under `backend/tests/`. They run with [pytest](https://docs.pytest.org/) and are executed in CI via the [Backend CI](https://github.com/Cleantech-IR/epsa/blob/main/.github/workflows/backend-ci.yml) workflow when `backend/**` changes on `main` or `dev`.

---

## Requirements

- Python 3.11+ (matches CI)
- Dependencies:

```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt
```

Use the project virtual environment (see [Backend setup](setup.md)).

---

## Quick start

From `backend/`:

```bash
pytest
```

This runs the **default suite**: unit tests and light API smoke tests. It **excludes** tests marked `integration` or `playwright` (see `pytest.ini`).

---

## Test layout

```
backend/tests/
  conftest.py              # env defaults, stubs, shared fixtures
  unit/
    utils/                 # pure helpers (e.g. FCM token merge)
    services/              # app/services/* (mocked externals)
    api/                   # HTTP routes (async_client + mocks)
    pdf/                   # PDF processor regressions
    workers/               # report_generator, export_worker, queue dequeue
  integration/
    api/                   # harness smoke (minimal + full app)
    report/                # report job lifecycle (SQLite + mocked Firebase/queue)
```

| Directory | Purpose |
|-----------|---------|
| `unit/services` | Billing, cache, queues, plan config, report builder helpers |
| `unit/api` | Auth-related guards, Stripe webhook, plans, contact, geo proxies |
| `unit/pdf` | Empty-state PDF processors (electrical, executive summary, cover) |
| `unit/workers` | Report/export workers with mocked DB, storage, and SSE stream |
| `integration/report` | Report/export job API (slim FastAPI app), worker→DB, queue (`@pytest.mark.integration`) |
| `integration` (other) | Postgres-backed tests (e.g. service territory when `EPSA_RUN_DB_TESTS=1`) |

---

## Markers

Defined in `backend/pytest.ini`:

| Marker | Meaning |
|--------|---------|
| `integration` | Needs Postgres, Redis, or real external services |
| `playwright` | Launches a browser (not run in default CI) |

Examples:

```bash
# Report job lifecycle integration (SQLite; slim reports-only app, no app.main/geopandas)
pytest tests/integration/report/test_report_job_api.py tests/integration/report/test_report_job_worker_db.py tests/integration/report/test_export_job_lifecycle.py -m integration -o "addopts=-ra --strict-markers"

# All integration tests (includes optional Postgres service-area test)
pytest -m integration

# Everything (override default filter)
pytest -o "addopts=-ra --strict-markers"
```

---

## Environment

`conftest.py` sets safe test defaults (no production Sentry, rate limiting off, stubbed Firebase/Twilio when needed). You do **not** need a full `.env` for the default suite.

Optional variables:

| Variable | Purpose |
|----------|---------|
| `EPSA_RUN_DB_TESTS` | Set to `1` to enable Postgres integration tests |
| `EPSA_SERVICE_TERRITORY_AOI_PKL` | Path to AOI pickle for service-territory regression |

See also [Environment variables](env-vars.md) for application configuration (separate from test harness defaults).

**OneDrive / slow integration runs:** Report job integration tests use a **reports-only** FastAPI app (`get_slim_reports_app()`), not `app.main`, so pytest does not import geopandas or the full router tree. If the repo or `.venv` is under OneDrive, mark `.venv` as *Always keep on this device* or move the venv outside `Documents` to avoid mass file hydration.

---

## Coverage

```bash
pytest --cov=app --cov-report=term-missing
```

---

## CI behavior

- **Workflow:** Backend CI
- **Triggers:** Push or PR to `main` / `dev` when `backend/**` or the workflow file changes
- **Command:** `pytest` in `backend/` with test env vars (no prod secrets)
- **Install:** `requirements.txt` + `requirements-dev.txt` (includes geopandas and full app stack)

---

## Related docs

- In-repo developer notes: `backend/tests/README.md`
- [Redis and workers](redis.md) — optional for integration queue tests
- [API reference](api.md) — route map for API unit tests
