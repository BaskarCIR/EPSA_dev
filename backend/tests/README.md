# Backend tests

Published docs: [Backend tests](../../docs/backend/tests.md) (MkDocs).

## Layout

```
tests/
  conftest.py          # shared fixtures (app, async_client, mocks)
  unit/                # no external services (default CI)
    utils/             # pure helpers
    services/          # service modules
    workers/           # report_generator, export_worker
    pdf/               # PDF processors
  integration/         # HTTP or DB wiring (@pytest.mark.integration)
    api/               # FastAPI routes
    report/            # report-specific integration
```

## Install

```bash
cd backend
pip install -r requirements.txt -r requirements-dev.txt
```

## Run

Default (unit only; excludes `integration` and `playwright` markers):

```bash
pytest
```

With coverage:

```bash
pytest --cov=app --cov-report=term-missing
```

Integration tests:

```bash
# Report job lifecycle (slim reports router only — not app.main; faster under OneDrive)
pytest tests/integration/report/test_report_job_api.py tests/integration/report/test_report_job_worker_db.py tests/integration/report/test_export_job_lifecycle.py -m integration -o "addopts=-ra --strict-markers"

# All integration markers
pytest -m integration

# Service territory AOI regression (needs Postgres + aoi_union.pkl):
set EPSA_RUN_DB_TESTS=1
pytest tests/integration/report/service_area -m integration
```

Playwright (optional, not in default CI):

```bash
pytest -m playwright
```

## Environment

Tests set safe defaults in `conftest.py` (no Sentry, rate limit off, Firebase stubbed).

For local overrides, use `.env` or export:

| Variable | Purpose |
|----------|---------|
| `EPSA_RUN_DB_TESTS` | Set to `1` to run DB integration tests |
| `EPSA_SERVICE_TERRITORY_AOI_PKL` | Path to AOI pickle for service territory test |

Do not commit secrets. CI uses only unit tests unless a job explicitly enables integration markers.
