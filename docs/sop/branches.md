# Branch Strategy

EPSA uses a simplified Git Flow with feature-based branches.
All team members follow this model — no exceptions.

---

## Permanent Branches

| Branch | Purpose | Who Can Push | Protected |
|---|---|---|---|
| `main` | Production only. Live code. | No one directly | ✅ Yes — 1 approval |
| `dev` | Integration. All features merge here. | Via PR only | ✅ Yes — 1 approval |

!!! warning
    Never push directly to `main` or `dev`.
    Even the team lead must use a PR.

---

## Branch Naming Convention

Every branch must follow this exact format:

```
<type>/<issue-number>-<short-description>
```

| Type | When to Use | Example |
|---|---|---|
| `feat/` | New feature or enhancement | `feat/42-solar-report-pdf` |
| `fix/` | Bug fix (non-urgent) | `fix/67-null-crash-report` |
| `hotfix/` | Urgent production fix | `hotfix/99-login-broken` |
| `chore/` | Config, deps, cleanup, docs | `chore/12-update-env-config` |
| `refactor/` | Code restructure, no new feature | `refactor/55-gis-layer-cleanup` |

---

## Real EPSA Branch Examples

| ❌ Old (Wrong) | ✅ New (Correct) |
|---|---|
| `micah_fix` | `fix/67-report-section-null-crash` |
| `kd_t` | `feat/89-distribution-layer-uk` |
| `kd_snew` | `feat/91-sv-network-layer` |
| `SV_DistLG` | `feat/78-sv-dist-lg-layer` |
| `beta-feedback` | `chore/115-beta-user-feedback` |
| `electrical_data_layer_uk_ad` | `feat/78-electrical-infra-uk` |
| `leadgen-csv-export-null-handling` | `fix/103-leadgen-csv-null-export` |

---

## Branch Flow

```
main                          ← production only, protected
  └── dev                     ← everyone merges features here
        ├── feat/42-solar-report-pdf
        ├── fix/67-null-crash
        └── feat/78-elec-layer-uk
```

**Rules:**

- Always branch from `dev` — never from `main`
- Always PR back into `dev` — never directly to `main`
- `dev → main` only during a planned release

---

## Branch Lifecycle

Every branch must go through this exact lifecycle:

1. Create branch from latest `dev`
2. Work on your feature or fix
3. Push and open PR targeting `dev`
4. Get 1 approval + CI passes
5. Merge PR into `dev`
6. **Delete the branch immediately after merge**

---

## Hotfix Exception (Production Emergency)

When production (`main`) is broken and needs an immediate fix:

```bash
# Branch from main, not dev
git checkout main
git pull origin main
git checkout -b hotfix/99-login-broken

# Fix, commit, push
git commit -m "hotfix(auth): fix token expiry crash"
git push origin hotfix/99-login-broken
```

- PR targets `main` (not `dev`)
- Requires 1 approval
- After merging to `main`, immediately sync back to `dev`:

```bash
git checkout dev
git merge main
git push origin dev
```

---

## Stale Branch Policy

| Status | Action |
|---|---|
| Merged | Delete immediately |
| Open PR, no activity 7+ days | Author must update or close |
| No PR, no activity 14+ days | Team lead deletes |

!!! tip
    **79 stale branches = zero visibility.**
    The EPSA repo had this problem. Every branch older than 2 weeks
    with no PR should be deleted.