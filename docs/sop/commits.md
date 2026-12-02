# Commit Standards

EPSA follows **Conventional Commits** format.
This keeps git history readable and enables automatic changelog generation.

---

## Format

```
<type>(<scope>): <short description>
```

- **type** — what kind of change
- **scope** — which part of EPSA (optional but recommended)
- **description** — short, present tense, lowercase, no period at end

---

## Types

| Type | When to Use | Example |
|---|---|---|
| `feat` | New feature | `feat(report): add PDF export endpoint` |
| `fix` | Bug fix | `fix(leadgen): handle null CSV data` |
| `hotfix` | Urgent production fix | `hotfix(auth): fix token expiry crash` |
| `chore` | Config, deps, cleanup | `chore: update requirements.txt` |
| `refactor` | Restructure, no new behavior | `refactor(gis): simplify layer loading` |
| `docs` | Documentation only | `docs: add GeoServer setup guide` |
| `style` | Formatting, linting | `style: fix ESLint warnings in ReportPanel` |
| `test` | Adding or fixing tests | `test(api): add solar report export tests` |

---

## EPSA Scopes

Use these scopes to identify which part of EPSA changed:

| Scope | Area |
|---|---|
| `report` | DDR report generation (PDF/DOCX) |
| `gis` | GeoServer layers, PostGIS, Mapbox |
| `auth` | Firebase authentication |
| `analysis` | Site feasibility, NREL, FEMA, USFWS |
| `leadgen` | Lead generation features |
| `billing` | Stripe payments and subscriptions |
| `dashboard` | Project dashboard UI |
| `api` | Backend API changes |
| `db` | Database migrations, models |
| `ci` | GitHub Actions workflows |
| `docs` | Documentation site |

---

## Good vs Bad Commits

| ❌ Bad | ✅ Good |
|---|---|
| `fix stuff` | `fix(report): handle empty sections in PDF export` |
| `updated code` | `refactor(gis): extract layer factory into service` |
| `wip` | `feat(dashboard): add solar yield chart (WIP)` |
| `changes` | `chore: update requirements.txt with WeasyPrint` |
| `bug fix` | `fix(leadgen): handle null value on CSV export` |
| `added feature` | `feat(analysis): integrate USFWS species API` |

---

## Multi-line Commits (for complex changes)

```bash
git commit -m "feat(report): add PDF export for DDR reports

- Add POST /api/report/{id}/export endpoint
- Integrate WeasyPrint for PDF generation
- Add Download PDF button to ReportPanel component
- Show loading spinner during generation

Closes #42"
```

---

## Commit Frequency

!!! tip "Commit Small and Often"
    - One logical change per commit
    - Don't bundle unrelated changes together
    - Commit working code — not broken half-finished work
    - Push to your branch at end of every day (even WIP)

---

## Quick Reference

```bash
# Feature work
git commit -m "feat(gis): add flood zone overlay to MapView"

# Bug fix  
git commit -m "fix(auth): handle expired Firebase token on refresh"

# Configuration
git commit -m "chore: add NREL_API_KEY to .env.example"

# Documentation
git commit -m "docs: add PostGIS setup steps to installation guide"

# Database
git commit -m "feat(db): add migration for project status enum"
```