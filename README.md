# EPSA — Energy Project Siting Assistant

![Docs Deploy](https://github.com/Cleantech-IR/epsa/actions/workflows/deploy-docs.yml/badge.svg)
![Frontend](https://img.shields.io/badge/Frontend-React%20%2B%20Vite-61DAFB?logo=react&logoColor=white)
![Backend](https://img.shields.io/badge/Backend-FastAPI-009688?logo=fastapi&logoColor=white)
![Maps](https://img.shields.io/badge/Maps-Mapbox-000000?logo=mapbox&logoColor=white)
![License](https://img.shields.io/badge/License-Private-informational)

AI-powered site due diligence for renewable energy projects.

EPSA helps teams evaluate sites in seconds by combining environmental constraints, infrastructure intelligence, regulatory context, and AI-assisted insights into one workflow.

[Live Product](https://epsa.app/home) · [Platform](https://epsa.app/map) · [Documentation](https://cleantech-ir.github.io/epsa)

![EPSA Product Preview](https://epsa.app/home/assets/images/home/epsa_map_light.png)

---

## Powered by CIR

<p>
  <img src="https://epsa.app/home/assets/logo/EPSA-logo-black.png" alt="EPSA Logo" height="52" />
  &nbsp;&nbsp;&nbsp;
  <img src="https://epsa.app/home/assets/logo/flogo-transparent.png" alt="CIR Logo" height="52" />
</p>

EPSA is **CIR's first SaaS platform**, built to productize years of due diligence expertise into a fast, scalable, and repeatable workflow.

Built and maintained by [CleanTech Industry Resources (CIR)](https://cleantechindustryresources.com).

---

## Why EPSA

- Reduce site screening time from weeks to minutes
- Standardize due diligence with consistent, repeatable workflows
- Generate DDR-ready outputs faster for decision makers
- Improve early-stage project confidence with geospatial + regulatory context

---

## Core Capabilities

- Environmental constraint analysis (flood, wetlands, protected context)
- Infrastructure intelligence (grid, substations, access context)
- Regulatory and zoning-oriented screening support
- AI-powered sentiment/regional context signals
- Async report and export pipeline (DDR workflow)

---

## Product Surface

- `frontend/` — React + TypeScript + Vite application
- `backend/` — FastAPI APIs + async workers
- `landing/` — marketing/website pages
- `docs/` — MkDocs documentation site

---

## Quick Start (Local)

1. Clone repository
2. Get env files from team OneDrive:
   - `backend/.env`
   - `frontend/.env`
   - `frontend/.env.production`
3. Add Firebase admin credentials:
   - `backend/credentials/firebase-admin.json`
4. Start local Redis:
   - `docker-compose up -d redis`
5. Run services:
   - backend API
   - report worker
   - export worker
   - frontend app

Full setup guide: [`docs/installation.md`](docs/installation.md)

---

## Documentation

- Home: [`docs/index.md`](docs/index.md)
- Installation: [`docs/installation.md`](docs/installation.md)
- Architecture: [`docs/architecture/overview.md`](docs/architecture/overview.md)
- Backend: [`docs/backend/setup.md`](docs/backend/setup.md)
- Frontend: [`docs/frontend/setup.md`](docs/frontend/setup.md)
- Deployment:
  - [`docs/deployment/mkdocs.md`](docs/deployment/mkdocs.md)
  - [`docs/deployment/current-deployment.md`](docs/deployment/current-deployment.md)
  - [`docs/deployment/current-issues.md`](docs/deployment/current-issues.md)
  - [`docs/deployment/runbook.md`](docs/deployment/runbook.md)

---

## Current Deployment Model

- App deployment is currently manual (frontend/backend/landing workflows)
- GeoServer layer management is currently manual via GeoServer UI
- Managed dependencies include AWS RDS, Firebase, Stripe, PostHog, and Sentry

See deployment docs for current process and known issues.

---

## Team

EPSA is powered by CIR domain expertise and engineering workflows focused on practical, production-oriented renewable energy siting.

### Meet the Team

**Leadership**

- **Santhosh Velan** — Lead Automation Engineer [![LinkedIn](https://img.shields.io/badge/LinkedIn-Profile-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/santhosh-kumar-m-sc-ba09b8191/)

**Engineering**

- **Rajnish Kushwaha** — Web Developer [![LinkedIn](https://img.shields.io/badge/LinkedIn-Profile-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/krrajnishkush/)
- **Saransh Jaiswal** — Automation Associate [![LinkedIn](https://img.shields.io/badge/LinkedIn-Profile-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/saranshjaiswal12/)
- **Khushi Dhare** — Automation Associate [![LinkedIn](https://img.shields.io/badge/LinkedIn-Profile-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/khushi-dhar-446538152/)
- **Adarsh Gupta** — Automation Intern [![LinkedIn](https://img.shields.io/badge/LinkedIn-Profile-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/adarsh-gupta-67996a182/)
- **Gilbert Johnson** — Web Developer [![LinkedIn](https://img.shields.io/badge/LinkedIn-Profile-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/gilbert-johnson-7373b6255/)

**Data**

- **Madhuswaran P V** — Data Analyst [![LinkedIn](https://img.shields.io/badge/LinkedIn-Profile-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/matheswaran-p-v-508399183/)
- **Pragati Singh** — Data Analyst [![LinkedIn](https://img.shields.io/badge/LinkedIn-Profile-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/pragati-singh-550933195/)
- **Baskar Muthu** — Data Engineer [![LinkedIn](https://img.shields.io/badge/LinkedIn-Profile-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/baskar-muthu/)
