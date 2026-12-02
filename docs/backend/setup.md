# Backend Setup

This setup reflects the current EPSA workflow:
- backend API runs locally
- workers run locally
- Redis runs locally via Docker
- database and GeoServer are production-managed

---

## Requirements

- Python 3.11+
- Docker Desktop (for Redis)
- Backend env file from team OneDrive (`backend/.env`)
- Firebase admin credentials from OneDrive (`backend/credentials/firebase-admin.json`)

---

## 1) Start Redis (Local)

From repo root:

```bash
docker-compose up -d redis
docker-compose ps
```

Quick health check:

```bash
docker-compose exec redis redis-cli ping
# expected: PONG
```

---

## 2) Setup and Run Backend API

Open terminal 1:

```bash
cd backend
python -m venv .venv

# Windows
.venv\Scripts\activate

# Mac/Linux
# source .venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Verify:

- `http://localhost:8000/health`
- `http://localhost:8000/api/docs`
- `http://localhost:8000/api/redoc`

---

## 3) Run Required Workers

Workers are required for async report/export flows.
Run each worker in a separate terminal while backend API is running.

Terminal 2 (report generator):

```bash
cd backend
.venv\Scripts\activate

# first-time only
playwright install chromium

python -m app.workers.report_generator
```

Terminal 3 (export worker):

```bash
cd backend
.venv\Scripts\activate
python -m app.workers.export_worker
```

Reference: `backend/app/workers/README.md`

---

## 4) Runtime Notes

- Do not run local DB/GeoServer for standard EPSA development.
- Keep `backend/.env` and credentials synced from OneDrive.
- Keep API and both workers running for full end-to-end testing.