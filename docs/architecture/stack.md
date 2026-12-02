# Tech Stack

This page summarizes the active EPSA stack used by product, backend services, and operations.

---

## Frontend Stack

| Technology | Role in EPSA |
|---|---|
| React + TypeScript | Product UI and typed app workflows |
| Vite | Local dev server and frontend build pipeline |
| Mapbox GL JS | Interactive map rendering and geospatial UX |
| Firebase Auth SDK | User authentication integration in frontend |
| Stripe client integration | Billing/subscription UI flows |

---

## Backend Stack

| Technology | Role in EPSA |
|---|---|
| FastAPI | Core API framework and service endpoints |
| Python worker modules | Async report/export processing |
| Redis | Queue/message broker for async job pipelines |
| SQLAlchemy + Pydantic | Data models, validation, and persistence boundaries |
| Playwright (worker dependency) | Browser-based capture used in report pipeline |

---

## Data and Spatial Layer

| Technology | Role in EPSA |
|---|---|
| Production-managed database | Persistent product/business/spatial data |
| Production-managed GeoServer | Spatial layers and GIS-serving infrastructure |
| Mapbox | Frontend geospatial visualization layer |

---

## Platform and Integrations

| Technology/Service | Role in EPSA |
|---|---|
| Docker Compose (local) | Runs Redis locally for development |
| Firebase | Authentication and storage services |
| Stripe | Payments/subscription lifecycle |
| External GIS/Energy APIs | Constraint, resource, and contextual analysis inputs |

---

## Dev Runtime Summary

- Run locally: frontend, backend API, report worker, export worker, Redis
- Use managed services: database, GeoServer, hosted external providers