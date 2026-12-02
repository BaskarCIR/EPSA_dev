# Frontend Report Flow

Frontend report experience depends on backend API + async workers.

---

## Runtime Requirements

For report generation/testing in local development, keep all running:

- Backend API (`uvicorn app.main:app --reload --port 8000`)
- Report worker (`python -m app.workers.report_generator`)
- Export worker (`python -m app.workers.export_worker`)
- Redis (`docker-compose up -d redis`)
- Frontend (`npm run dev`)

If workers are not running, report/export actions may stay pending or fail.

---

## Frontend Responsibilities

- Trigger report-related backend actions from user workflow
- Display processing/progress states
- Fetch and present final report/export outputs
- Handle transient errors with retry-friendly UI behavior

---

## Troubleshooting

### Report stuck in processing

- Confirm both workers are running
- Confirm Redis is healthy (`redis-cli ping` via container)
- Check backend logs for queue/worker errors

### Export action fails

- Confirm export worker is active
- Confirm backend env has required integrations configured
