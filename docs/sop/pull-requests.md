# Pull Request Process

Every change to `dev` or `main` goes through a Pull Request.
No direct pushes. No exceptions.

---

## PR Checklist (Before Opening)

```
✅ Branch is up to date with dev (git merge dev)
✅ Feature works locally end-to-end
✅ No console errors in frontend
✅ No unhandled exceptions in backend
✅ .env changes are documented in .env.example
✅ PR template is filled completely
```

---

## PR Template

This template is saved at `.github/PULL_REQUEST_TEMPLATE.md` in the repo.
GitHub auto-fills it every time you open a PR.

```markdown
## What does this PR do?
<!-- One line summary -->

## Related Issue
Closes #<issue-number>

## Type of Change
- [ ] feat  — new feature
- [ ] fix   — bug fix
- [ ] hotfix — urgent production fix
- [ ] chore — config/cleanup
- [ ] refactor

## Changes Made

### Frontend
-

### Backend
-

## How to Test
1.
2.

## Screenshots (if UI changes)

## Checklist
- [ ] Tested locally
- [ ] No console errors
- [ ] .env changes documented
- [ ] Branch is up to date with dev
```

---

## Opening a PR Step by Step

=== "New Feature / Fix"

    ```
    Base:    dev
    Compare: feat/42-solar-report-pdf

    Title:   feat(report): add PDF export for DDR reports
    ```

=== "Hotfix (Production Emergency)"

    ```
    Base:    main
    Compare: hotfix/99-login-broken

    Title:   hotfix(auth): fix token expiry crash on login
    ```

---

## PR Size Rule

| PR Size | Lines Changed | Verdict |
|---|---|---|
| Small | < 200 lines | ✅ Ideal |
| Medium | 200–500 lines | ✅ Acceptable |
| Large | 500–1000 lines | ⚠️ Split if possible |
| Too large | 1000+ lines | ❌ Must split |

!!! tip
    Large PRs are hard to review properly. If your feature is big,
    split it into multiple smaller PRs that each do one logical thing.

---

## Code Review — Reviewer's Job

The reviewer must:

- Check logic and correctness — not just style
- Verify the feature makes sense for EPSA (solar siting, GIS, DDR reports)
- Test locally if it's a UI or API change
- Leave specific, actionable comments
- Either **Approve** or **Request Changes** — no silent merges

| Review Outcome | Action |
|---|---|
| Approved | Author merges PR |
| Changes Requested | Author fixes, re-requests review |
| Draft PR | Do not merge — work in progress |

---

## Merge Strategy

| Branch Type | Merge Method | Why |
|---|---|---|
| `feat/*` → `dev` | **Squash and Merge** | Keeps dev history clean |
| `fix/*` → `dev` | **Squash and Merge** | One clean commit per fix |
| `dev` → `main` | **Merge Commit** | Preserves full history |
| `hotfix/*` → `main` | **Merge Commit** | Full traceability |

---

## After Merging

```bash
# Switch back to dev
git checkout dev
git pull origin dev

# Delete your branch locally
git branch -d feat/42-solar-report-pdf

# Delete from remote
git push origin --delete feat/42-solar-report-pdf
```

!!! warning
    Branch must be deleted within 24 hours of merge.
    GitHub can auto-delete — enable it at:
    **Settings → General → Automatically delete head branches ✅**