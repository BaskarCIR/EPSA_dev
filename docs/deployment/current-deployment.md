# Current EPSA Deployment

This page documents the **current** EPSA production deployment only.

---

## Infrastructure

| Item | Current State |
|---|---|
| Provider | Hostinger KVM 8 |
| Topology | Single VPS hosting all services |
| DNS/CDN | Cloudflare |
| Reverse Proxy | Nginx (containerized) |
| Runtime | Docker + Docker Compose |
| SSL | Manually managed certificates |

---

## Domains and Routing

| Domain | Current Routing |
|---|---|
| `epsa.app` | Frontend + backend routes |
| `epsa.app/home` | Landing page |
| `geoserver.epsa.app` | GeoServer |
| `forms.cleantechir.com` | cir-forms |

Current traffic path:

```text
Internet -> Cloudflare -> Hostinger VPS -> Nginx container -> service containers
```

---

## Running Services (Current Compose Stack)

| Service | Role |
|---|---|
| `nginx` | Reverse proxy and static/frontend serving |
| `backend` | FastAPI API service |
| `report-worker` | Async DDR/report processing |
| `export-worker` | Export processing |
| `geoserver` | Spatial layer serving |
| `cir-forms` | Forms service |
| `redis` | Queue backend for workers |

External managed services in use:

- AWS RDS (PostgreSQL + PostGIS)
- Firebase (auth + storage)
- Stripe
- Sentry
- PostHog
- NREL/FEMA/USFWS/Perplexity APIs

---

## Current Server Layout

```text
/home/webadmin/epsa/
|- EPSA-Web-Client/
|- EPSA-Backend/
|- cir-forms/
|- geoserver_data/
|- certs/
|- nginx.conf
`- docker-compose.yml
```

---

## Current Deployment Process

### Frontend

1. Build locally (`npm run build`)
2. Manually upload `dist/` to server (`/home/webadmin/epsa/EPSA-Web-Client/`)
3. Nginx serves updated files

### Backend

1. Manually upload `app/` folder to mounted backend path (`/home/webadmin/epsa/EPSA-Backend/app/`)
2. Restart containers (`backend`, `report-worker`, `export-worker`)
3. If new Python package is required, rebuild backend image and restart related containers

### Landing

1. Landing is static HTML/CSS (Tailwind-based)
2. Manually copy landing files to server home/nginx-served location

### GeoServer

1. No code deploy process currently
2. Layers are added manually through GeoServer UI
2. Layer data persisted in mounted volume

---

## Data and Platform Dependencies

- PostgreSQL/PostGIS: AWS RDS
- Firebase: authentication + metadata/storage use cases
- Monitoring tools in use for app telemetry:
  - Sentry (error tracking)
  - PostHog (analytics)
