# Git Workflow

Complete day-to-day git workflow for the EPSA team.
All 5 team members work feature-based — touching both frontend and backend per feature.

---

## The Golden Rules

!!! danger "Never Break These"
    1. **Never push directly to `main` or `dev`** — always use a feature branch + PR
    2. **Never merge your own PR** without at least 1 approval
    3. **Always delete your branch** immediately after merge

---

## Starting Any New Work

Every piece of work — feature, bug, chore — starts with a GitHub Issue.

```bash
# Step 1: Always start from latest dev
git checkout dev
git pull origin dev

# Step 2: Create your branch (include issue number)
git checkout -b feat/42-solar-report-pdf
```

!!! tip
    No issue = no branch. Create the GitHub Issue first, then branch from it.

---

## While Working — Stay in Sync

Pull from `dev` at least once per day to avoid big merge conflicts.

```bash
# Update dev
git checkout dev
git pull origin dev

# Bring changes into your feature branch
git checkout feat/42-solar-report-pdf
git merge dev
```

---

## Committing Your Work

```bash
# Stage changes
git add .

# Commit with convention (see Commit Standards)
git commit -m "feat(report): add PDF export button to ReportPanel"

# Push your branch
git push origin feat/42-solar-report-pdf
```

---

## Opening a Pull Request

When your feature is ready:

1. Go to **GitHub → Pull Requests → New Pull Request**
2. Set **Base: `dev`** | Compare: your branch
3. Fill the PR template completely
4. Link the issue: `Closes #42`
5. Add at least **1 reviewer**
6. Click **Create Pull Request**

!!! note "Draft PRs"
    If your work is 70% done but you want early feedback,
    open a **Draft PR**. It signals "work in progress — do not merge yet."

---

## After Your PR is Approved and Merged

```bash
# Switch back to dev
git checkout dev
git pull origin dev

# Delete your branch locally
git branch -d feat/42-solar-report-pdf

# Delete your branch on remote
git push origin --delete feat/42-solar-report-pdf
```

---

## Start of Day Checklist

```
✅ git checkout dev && git pull origin dev
✅ Check GitHub Projects board — any new assignments?
✅ If on a feature branch: git merge dev
✅ Check if any open PRs have review comments
```

## End of Day Checklist

```
✅ Push your current branch (even if WIP)
✅ Update the GitHub Issue with progress comment
✅ Move your card on the Projects board
✅ If PR is ready: request review
```