# EPSA Workers

Background workers for async report generation and export.

## Report Generator Worker

Processes report jobs from Redis queue. Generates report JSON, captures map screenshots via Playwright, and uploads to Firebase Storage.

```bash
# First-time setup: install Playwright browsers
playwright install chromium

python -m app.workers.report_generator
```

Requires: Redis, PostgreSQL, Firebase, Mapbox token (MAPBOX_ACCESS_TOKEN), and env vars (DATABASE_URL, REDIS_HOST, etc.).

## Export Worker

Processes PDF/DOCX export jobs from Redis queue.

```bash
python -m app.workers.export_worker
```

Requires: Same as report generator. Run both workers for full async flow.
