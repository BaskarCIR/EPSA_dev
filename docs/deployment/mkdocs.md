# MkDocs Deployment (GitHub Pages)

EPSA documentation is automatically deployed to GitHub Pages using GitHub Actions.

Workflow file:

- `.github/workflows/deploy-docs.yml`

---

## Trigger Rules

The workflow runs when:

- changes are pushed to branch `dev`, and
- at least one of these paths changes:
  - `docs/**`
  - `mkdocs.yml`
  - `.github/workflows/deploy-docs.yml`

It also supports manual execution via `workflow_dispatch`.

---

## Pipeline Steps

1. Checkout repository
2. Setup Python 3.11
3. Install docs dependencies:
   - `mkdocs`
   - `mkdocs-material`
   - `mkdocs-git-revision-date-localized-plugin`
4. Build docs in strict mode:
   - `mkdocs build --strict`
5. Upload `site/` as Pages artifact
6. Deploy artifact using GitHub Pages action

---

## Why Strict Mode Matters

The build uses `--strict`, so deployment fails on documentation issues like:

- invalid markdown links
- nav/file mismatches
- broken references detected during build

---

## Local Validation Before Push

Use this before pushing docs changes:

```bash
pip install mkdocs mkdocs-material mkdocs-git-revision-date-localized-plugin
mkdocs build --strict
```

---

## Troubleshooting

### Deployment did not trigger

- Confirm branch is `dev`
- Confirm changed files match trigger paths
- Or run workflow manually from GitHub Actions

### Build failed in CI

- Reproduce with `mkdocs build --strict` locally
- Fix invalid links or nav paths in `mkdocs.yml`
- Push fix to `dev`
