# Frontend Setup

## Requirements

- Node.js 20+
- npm 9+
- Frontend env files from team OneDrive
- Backend API running locally (`http://localhost:8000`)

## Local Setup (Standard EPSA Flow)

```bash
cd frontend

npm install

npm run dev
# Opens at http://localhost:5173
```

Use team-provided files:

- `frontend/.env`
- `frontend/.env.production` (for production build)

Do not rely on local-only sample values when working on shared environments.

## Runtime Dependencies

- Backend API local: `http://localhost:8000`
- Redis + backend workers must run for full report/export flows
- GeoServer and primary DB are managed services (configured via env)

## Quick Verification

- Open `http://localhost:5173`
- Login page loads and map context renders
- Frontend can reach backend endpoints without CORS/network errors