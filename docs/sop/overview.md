# Team SOP — Overview

Standard Operating Procedure for the EPSA development team.
5 people, feature-based workflow, monorepo.

---

## How the EPSA Team Works

All 5 team members work **feature-based** — meaning each person touches
both `frontend/` and `backend/` together for a single feature.
This is why EPSA uses a **monorepo** — one PR covers the complete feature.

```
One Feature = One Issue = One Branch = One PR
```

---

## Repository Structure

```
Cleantech-IR/epsa              ← monorepo (GitHub Organization)
├── frontend/                  ← Vite + React + TypeScript (Mapbox, Firebase)
├── backend/                   ← FastAPI + PostgreSQL/PostGIS + Redis
├── landing/                   ← Next.js marketing site
├── docs/                      ← This documentation site
└── .github/
    ├── workflows/             ← CI/CD (docs, frontend, backend)
    ├── PULL_REQUEST_TEMPLATE.md
    └── CODEOWNERS
```

---

## Permanent Branches

| Branch | Purpose | Protected |
|---|---|---|
| `main` | Production only — live code | ✅ 1 approval required |
| `dev` | Integration — all features merge here | ✅ 1 approval required |

---

## Full Workflow at a Glance

```
1. Create GitHub Issue
        ↓
2. Create branch from dev
   feat/<issue-number>-<description>
        ↓
3. Write code (frontend + backend together)
        ↓
4. Commit with convention
   feat(scope): description
        ↓
5. Open PR → target dev
   Fill template, link issue, add reviewer
        ↓
6. Code review → 1 approval
        ↓
7. Squash and Merge into dev
        ↓
8. Delete branch immediately
        ↓
9. Release: dev → main (team lead)
```

---

## SOP Pages

| Page | What's Covered |
|---|---|
| [Git Workflow](git-workflow.md) | Day-to-day commands, start/end of day routine |
| [Branch Strategy](branches.md) | Naming convention, branch types, lifecycle |
| [PR Process](pull-requests.md) | PR template, review rules, merge strategy |
| [Commit Standards](commits.md) | Conventional commits, EPSA scopes, examples |

---

## Team Rules Summary

!!! danger "The 3 Hard Rules"
    1. **Never push directly to `main` or `dev`**
    2. **Never merge your own PR** without at least 1 approval
    3. **Always delete your branch** immediately after merge