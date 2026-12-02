# Redis and Queue Workers

Redis is the only infrastructure service that runs locally by default.
It backs async queues used by backend workers.

---

## Start Redis

From repo root:

```bash
docker-compose up -d redis
docker-compose ps
```

Health check:

```bash
docker-compose exec redis redis-cli ping
# expected: PONG
```

---

## Worker Processes

Run both workers for full async flow:

### Report Generator Worker

```bash
cd backend
.venv\Scripts\activate
playwright install chromium   # first-time only
python -m app.workers.report_generator
```

### Export Worker

```bash
cd backend
.venv\Scripts\activate
python -m app.workers.export_worker
```

Reference: `backend/app/workers/README.md`

---

## Operational Notes

- Keep Redis, backend API, and both workers running together during testing.
- If Redis restarts, worker jobs may need to be retried from application flow.
- Use env variables (`REDIS_HOST`, `REDIS_PORT`, etc.) from `backend/.env`.

---

## Troubleshooting

### Redis not reachable

```bash
docker-compose restart redis
docker-compose exec redis redis-cli ping
```

### Worker errors

- Confirm backend virtual environment is active
- Confirm required env values are present
- Confirm Playwright browser install completed (report worker)
