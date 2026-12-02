# EPSA Backend
## Setup Instructions

1. Create a virtual environment and activate it:
```bash
python -m venv .venv
.venv\Scripts\activate # On macbook source .venv/bin/activate  # On Windows: .venv\Scripts\activate .venv\Scripts\Activate.ps1
```

2. Install dependencies:
```bash
pip install -r requirements.txt
```

3. Set up environment variables:
   - Copy `.env.example` to `.env`

4. Run the application:
```bash
uvicorn app.main:app --reload
```
# EPSA Workers

Background workers for async report generation and export.

## Report Generator Worker

Processes report jobs from Redis queue. Generates report JSON, captures map screenshots via Playwright, and uploads to Firebase Storage.

```bash
# First-time setup: install Playwright browsers
pip install playwright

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

## Report worker screenshot env (optional)

| Variable | Default | Purpose |
|----------|---------|---------|
| `SCREENSHOT_USE_SET_CONTENT` | `1` | In-memory HTML via Playwright `set_content` (no temp `file://` files) |
| `SCREENSHOT_REUSE_SHELL` | `0` | Reuse HTML page only; main map is recreated each capture (set `1` to skip `set_content`) |
| `SCREENSHOT_INSET_ENABLED` | `1` | Key-map inset when features are tiny vs context zoom |
| `SCREENSHOT_INSET_FEATURE_RATIO_THRESHOLD` | `0.10` | Overlay/context span ratio below which inset shows |
| `SCREENSHOT_MAP_READY_TIMEOUT_MS` | `20000` | Playwright wait for `window.mapReady` (extra 8s when inset) |
| `SCREENSHOT_MAP_IDLE_TIMEOUT_MS` | `18000` | Tile wait in shell (main map) |
| `SCREENSHOT_INSET_IDLE_TIMEOUT_MS` | `12000` | Tile wait for inset map |
| `SCREENSHOT_APPLY_CONFIG_TIMEOUT_MS` | `60000` | Hard cap on `applyCaptureConfig` evaluate |
| `SCREENSHOT_SET_CONTENT_TIMEOUT_MS` | `30000` | `set_content` navigation timeout |
| `SCREENSHOT_PAGE_TIMEOUT_MS` | `60000` | Default Playwright page / screenshot timeout |
| `SCREENSHOT_PARALLEL_PAGES` | `3` | Parallel Playwright pages (use `2` if basemaps are blank) |
## Tests

```bash
pip install -r requirements.txt -r requirements-dev.txt
pytest
```

See [tests/README.md](tests/README.md) for layout, markers (`integration`, `playwright`), and DB test env vars.
