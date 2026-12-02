# Deployment Runbook (Current Manual Process)

This runbook is the operational checklist for **current** EPSA deployments.
It documents the manual process used today for frontend, backend, and landing updates.

---

## Before You Start

- Confirm you are deploying the correct branch/commit
- Confirm server SSH access is available
- Confirm you have a quick rollback copy of current files
- Announce deployment window to team (recommended)

---

## 1) Frontend Deploy Runbook

Target path:

- `/home/webadmin/epsa/EPSA-Web-Client/`

Steps:

1. Build frontend locally:

   ```bash
   cd frontend
   npm install
   npm run build
   ```

2. Upload built files from local `frontend/dist/` to:
   - `/home/webadmin/epsa/EPSA-Web-Client/`

3. Verify deployment:
   - open `https://epsa.app`
   - hard refresh
   - confirm login/map loads and API calls succeed

Notes:
- Nginx serves files directly; no frontend container restart typically required.

---

## 2) Backend Deploy Runbook

Target path:

- `/home/webadmin/epsa/EPSA-Backend/app/`

### A. App code change only (no new package)

1. Upload updated `backend/app/` files to server path above.
2. Restart services:

   ```bash
   docker-compose restart backend report-worker export-worker
   ```

3. Verify:
   - backend health endpoint responds
   - key API endpoint check via Swagger
   - report/export flow starts and completes

### B. New Python package added

1. Upload code changes.
2. Rebuild backend image and restart related services:

   ```bash
   docker-compose build backend
   docker-compose up -d backend report-worker export-worker
   ```

3. Verify same checks as above.

---

## 3) Landing Deploy Runbook

Landing is static HTML/CSS (Tailwind-based).

Steps:

1. Prepare updated landing files locally.
2. Upload files to nginx-served landing location on server (home path used by current setup).
3. Verify:
   - open `https://epsa.app/home`
   - confirm hero, styles, and sections load correctly

---

## 4) GeoServer Operational Runbook

There is no code deployment flow currently.

Steps:

1. Login to GeoServer UI.
2. Add/update layers manually.
3. Validate layers from frontend map workflows after changes.

---

## 5) Post-Deploy Checklist

- `https://epsa.app` is reachable
- `https://epsa.app/home` is reachable
- API responses healthy
- report worker and export worker running
- Redis-connected flows working
- critical path tested (login -> map -> analysis/report trigger)

---

## 6) Known Risks During Current Deploy

- No automated rollback
- Possible user-facing downtime during backend restart
- Manual file copy errors can cause partial/broken deploys
- Limited centralized monitoring for immediate detection
