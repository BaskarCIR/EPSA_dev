# EPSA Installation Guide (Quick Setup)

This guide reflects the current local workflow:
- Use shared environment files from OneDrive
- Use shared Firebase admin credentials from OneDrive
- Run only Redis locally
- Run backend, frontend, and both backend workers
- Use `landing/` only when working on landing pages

Estimated setup time: **15-25 minutes** (first-time setup can be longer).

---

## Prerequisites

Install these tools first:

| Tool | Recommended Version | Check Command |
|---|---|---|
| Python | 3.11+ | `python --version` |
| Node.js | 20+ | `node --version` |
| npm | 9+ | `npm --version` |
| Docker Desktop | Latest | `docker --version` |
| Git | Latest stable | `git --version` |

!!! tip "Windows"
    Use PowerShell and keep Docker Desktop running before starting Redis.

---

## Step 1 - Clone the Repository

```bash
git clone https://github.com/Cleantech-IR/epsa.git
cd epsa
```

---

## Step 2 - Copy Environment Files from OneDrive

Get environment details/files from your team OneDrive and place them in:

- `backend/.env`
- `frontend/.env`
- `frontend/.env.production` (needed for production build)

If these files do not exist yet, create them and paste values from OneDrive.

!!! warning "Do not commit secrets"
    Never commit real `.env` files or credentials to git.

---

## Step 3 - Add Firebase Admin Credentials

Get `firebase-admin.json` from OneDrive and place it at:

- `backend/credentials/firebase-admin.json`

Expected backend env reference:

```bash
FIREBASE_CREDENTIALS_PATH=credentials/firebase-admin.json
```

---

## Step 4 - Start Local Redis

Only Redis is required locally. Database and GeoServer are used from production-managed services.

Redis needs a password. Pick one for your machine and put it in two places:

- a `.env` file in the repo root, which `docker-compose.yaml` reads;
- `REDIS_PASSWORD` in `backend/.env`, with the same value.

Both files are gitignored. Never write the password into `docker-compose.yaml` itself.

```bash
# From repo root
echo "REDIS_PASSWORD=<your local password>" > .env
docker-compose up -d redis
docker-compose ps
```

You should see `epsa-redis` in running state.

Optional quick check:

```bash
docker-compose exec redis redis-cli ping
# expected: PONG
```

---

## Step 5 - Run Backend API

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

Backend checks:

```text
http://localhost:8000/health
http://localhost:8000/api/docs
```

---

## Step 6 - Run Backend Workers (Both Required)

Workers live in `backend/app/workers/README.md`.
Run them in separate terminals while backend is running.

Open terminal 2 (report generator worker):

```bash
cd backend
.venv\Scripts\activate

# First-time setup only
playwright install chromium

python -m app.workers.report_generator
```

Open terminal 3 (export worker):

```bash
cd backend
.venv\Scripts\activate
python -m app.workers.export_worker
```

---

## Step 7 - Run Frontend App

Open terminal 4:

```bash
cd frontend
npm install
npm run dev
```

Open:

```text
http://localhost:5173
```

---

## Step 8 - Landing Page Workflow (Only If Needed)

If you are working on landing pages, follow `landing/readme.md`.

Typical landing workflow:

```bash
cd landing
npm install

# Tailwind watch for development
npm run start:tailwind
```

For production Tailwind build:

```bash
npm run build:tailwind
```

---

## Quick Run Checklist

Make sure all of these are running:

- Redis container (`epsa-redis`)
- Backend API (`uvicorn app.main:app --reload --port 8000`)
- Report generator worker (`python -m app.workers.report_generator`)
- Export worker (`python -m app.workers.export_worker`)
- Frontend dev server (`npm run dev`)

---

## Common Issues

### `Firebase credential file not found`

- Confirm file exists: `backend/credentials/firebase-admin.json`
- Confirm env path: `FIREBASE_CREDENTIALS_PATH=credentials/firebase-admin.json`

### `Redis connection refused`

```bash
docker-compose restart redis
docker-compose exec redis redis-cli ping
```

### Worker fails on screenshot/browser

Run once in backend environment:

```bash
playwright install chromium
```

### Frontend API errors

- Check `frontend/.env` `VITE_API_BASE_URL`
- Check backend is running on port `8000`

---

## Need Help?

- Ask team for the latest OneDrive env/credentials pack
- Check worker notes in `backend/app/workers/README.md`
- Check landing instructions in `landing/readme.md`
